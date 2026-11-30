import logging
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import HTTPException, status
from supabase import Client, create_client
from supabase.lib.client_options import SyncClientOptions

from app.core.config import Settings
from app.core.security import AuthenticatedUser
from app.schemas.media import (
    TranscriptionResponse,
    TranscriptionSegment,
    TranscriptionStatusLiteral,
)
from app.schemas.summary import (
    ActionItemSourceLiteral,
    GeminiMeetingSummaryOutput,
    SummaryActionItem,
    SummaryResponse,
    SummaryStatusLiteral,
)

logger = logging.getLogger(__name__)

SUPPORTING_TIMESTAMP_PATTERN = re.compile(r"\[(\d{1,2}:\d{2}(?::\d{2})?)\]")
SUPPORTED_EXTENSIONS = {".mp3", ".wav", ".m4a", ".mp4", ".mov"}
SAFE_FILENAME_PATTERN = re.compile(r"^[A-Za-z0-9._() -]+$")


@dataclass(frozen=True)
class OwnedMeetingMedia:
    meeting_id: UUID
    user_id: UUID
    storage_bucket: str
    storage_path: str
    source_filename: str
    media_format: str
    transcription_status: TranscriptionStatusLiteral


@dataclass(frozen=True)
class MeetingSummaryContext:
    meeting_id: UUID
    user_id: UUID
    title: str
    category: str
    participants: List[str]
    transcript_text: str
    summary_status: SummaryStatusLiteral


@dataclass(frozen=True)
class MeetingQATranscriptSegment:
    timestamp_label: str
    speaker_name: str
    content: str
    start_ms: Optional[int] = None


@dataclass(frozen=True)
class MeetingQAContext:
    meeting_id: UUID
    user_id: UUID
    title: str
    category: str
    date_label: str
    participants: List[str]
    notes: str
    segments: List[MeetingQATranscriptSegment]
    transcript_text: str
    valid_timestamps: List[str]
    summary_preview: str
    executive_summary: List[str]
    key_decisions: List[str]
    action_items: List[SummaryActionItem]


def _create_data_client(user: AuthenticatedUser, settings: Settings) -> Client:
    url = settings.supabase_url.strip()
    if not url:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="SUPABASE_URL is not configured.",
        )

    # Prefer RLS-enforced user-scoped client (anon key + verified user JWT) whenever configured
    # so PostgreSQL and Storage RLS policies provide defense-in-depth alongside Python checks.
    if settings.supabase_anon_key.strip() and user.access_token.strip():
        return create_client(
            url,
            settings.supabase_anon_key.strip(),
            options=SyncClientOptions(
                headers={"Authorization": f"Bearer {user.access_token}"}
            ),
        )

    if settings.supabase_service_role_key.strip():
        return create_client(url, settings.supabase_service_role_key.strip())

    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Supabase credentials are not configured on the backend.",
    )


def validate_meeting_storage_path(
    storage_path: str,
    expected_user_id: UUID,
    expected_meeting_id: UUID,
) -> tuple[str, str]:
    """
    Strictly validate `{user_id}/{meeting_id}/{filename}` paths stored in PostgreSQL
    to prevent path traversal, cross-user path injection, and unsupported extensions.
    Returns `(validated_storage_path, safe_filename)`.
    """
    raw = (storage_path or "").strip()
    if not raw:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This meeting does not have an uploaded media file in storage.",
        )

    if "\x00" in raw or "\\" in raw or raw.startswith("/") or raw.endswith("/"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid storage path format.",
        )

    parts = raw.split("/")
    if len(parts) != 3 or ".." in parts or "." in parts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Storage path must match {user_id}/{meeting_id}/{filename}.",
        )

    path_user, path_meeting, filename = parts
    if path_user != str(expected_user_id) or path_meeting != str(expected_meeting_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Storage path does not belong to the authenticated user or meeting.",
        )

    if not filename or Path(filename).name != filename or not SAFE_FILENAME_PATTERN.match(filename):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported or unsafe characters in stored filename.",
        )

    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported media format '{ext}'. Supported formats: MP3, WAV, M4A, MP4, MOV.",
        )

    return raw, filename


class SupabaseMeetingService:
    """Handles authenticated meeting ownership checks, Storage downloads, and transcript persistence."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def _fetch_owned_meeting_row(
        self,
        user: AuthenticatedUser,
        meeting_id: UUID,
    ) -> Dict[str, Any]:
        client = _create_data_client(user, self.settings)

        try:
            res = (
                client.table("meetings")
                .select("*")
                .eq("id", str(meeting_id))
                .maybe_single()
                .execute()
            )
        except Exception as exc:
            logger.exception("Failed querying meeting %s: %s", meeting_id, exc)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to verify meeting record in Supabase.",
            ) from exc

        row: Optional[Dict[str, Any]] = getattr(res, "data", None)
        if not row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Meeting not found or access denied.",
            )

        row_user_id = str(row.get("user_id", ""))
        if row_user_id != str(user.id):
            logger.warning(
                "Unauthorized access attempt: user=%s tried meeting=%s owned_by=%s",
                user.id,
                meeting_id,
                row_user_id,
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this meeting.",
            )

        return row

    @staticmethod
    def _extract_participant_names(raw_participants: Any) -> List[str]:
        participant_names: List[str] = []
        if isinstance(raw_participants, list):
            for entry in raw_participants:
                if isinstance(entry, dict) and entry.get("name"):
                    participant_names.append(str(entry["name"]).strip())
                elif isinstance(entry, str) and entry.strip():
                    participant_names.append(entry.strip())
        return participant_names

    @staticmethod
    def _map_action_items(act_rows: List[Dict[str, Any]]) -> List[SummaryActionItem]:
        action_items: List[SummaryActionItem] = []
        for item in act_rows:
            raw_source = str(item.get("source") or "manual").lower()
            src: ActionItemSourceLiteral = "ai" if raw_source == "ai" else "manual"
            action_items.append(
                SummaryActionItem(
                    id=str(item["id"]) if item.get("id") else None,
                    task=str(item.get("task") or ""),
                    owner_name=str(item.get("owner_name") or "Unassigned"),
                    due_date_label=str(item.get("due_date_label") or "TBD"),
                    completed=bool(item.get("completed", False)),
                    source=src,
                )
            )
        return action_items

    def get_owned_meeting_media(
        self,
        user: AuthenticatedUser,
        meeting_id: UUID,
    ) -> OwnedMeetingMedia:
        row = self._fetch_owned_meeting_row(user, meeting_id)

        bucket = (row.get("media_storage_bucket") or self.settings.supabase_media_bucket).strip()
        if bucket != self.settings.supabase_media_bucket:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unexpected media storage bucket.",
            )

        storage_path, filename = validate_meeting_storage_path(
            row.get("media_storage_path") or "",
            expected_user_id=user.id,
            expected_meeting_id=meeting_id,
        )

        raw_status = str(row.get("transcription_status") or "pending").lower()
        t_status: TranscriptionStatusLiteral = (
            raw_status
            if raw_status in {"pending", "processing", "completed", "failed"}
            else "pending"
        )  # type: ignore[assignment]

        return OwnedMeetingMedia(
            meeting_id=meeting_id,
            user_id=user.id,
            storage_bucket=bucket,
            storage_path=storage_path,
            source_filename=row.get("audio_file_name") or filename,
            media_format=(row.get("media_format") or Path(filename).suffix.lstrip(".")).upper(),
            transcription_status=t_status,
        )

    def download_media_to_path(
        self,
        user: AuthenticatedUser,
        media: OwnedMeetingMedia,
        destination_dir: Path,
    ) -> Path:
        safe_name = Path(media.storage_path).name
        target_path = (destination_dir / safe_name).resolve()
        if target_path.parent != destination_dir.resolve():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Resolved temporary file path escaped working directory.",
            )

        client = _create_data_client(user, self.settings)
        try:
            payload = client.storage.from_(media.storage_bucket).download(media.storage_path)
        except Exception as exc:
            logger.warning(
                "Storage download failed for meeting=%s path=%s: %s",
                media.meeting_id,
                media.storage_path,
                exc,
            )
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Media file could not be retrieved from private storage.",
            ) from exc

        if not payload:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Downloaded media file is empty.",
            )

        if len(payload) > self.settings.max_media_size_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"Media file exceeds backend limit of {self.settings.max_media_size_mb} MB.",
            )

        target_path.write_bytes(payload)
        return target_path

    def update_transcription_status(
        self,
        user: AuthenticatedUser,
        meeting_id: UUID,
        status_value: TranscriptionStatusLiteral,
        error_message: str = "",
        model: Optional[str] = None,
    ) -> None:
        client = _create_data_client(user, self.settings)
        payload: Dict[str, Any] = {
            "transcription_status": status_value,
            "transcription_error": error_message[:1000] if error_message else "",
        }
        if model is not None:
            payload["transcription_model"] = model

        try:
            (
                client.table("meetings")
                .update(payload)
                .eq("id", str(meeting_id))
                .eq("user_id", str(user.id))
                .execute()
            )
        except Exception as exc:
            logger.warning(
                "Could not update transcription_status on meeting=%s (ensure migration 003 is applied): %s",
                meeting_id,
                exc,
            )

    def save_completed_transcription(
        self,
        user: AuthenticatedUser,
        meeting_id: UUID,
        model: str,
        language: str,
        transcript_text: str,
        segments: List[TranscriptionSegment],
        duration_seconds: float,
    ) -> TranscriptionResponse:
        # Re-verify ownership before writing child transcript rows
        self._fetch_owned_meeting_row(user, meeting_id)
        client = _create_data_client(user, self.settings)
        transcribed_at = datetime.now(timezone.utc).isoformat()

        try:
            client.table("transcripts").delete().eq("meeting_id", str(meeting_id)).execute()

            if segments:
                rows_to_insert = [
                    {
                        "meeting_id": str(meeting_id),
                        "speaker_name": seg.speaker_name,
                        "speaker_role": seg.speaker_role,
                        "timestamp_label": seg.timestamp_label,
                        "segment_order": seg.segment_order,
                        "start_ms": seg.start_ms,
                        "end_ms": seg.end_ms,
                        "content": seg.content,
                    }
                    for seg in segments
                ]
                for i in range(0, len(rows_to_insert), 200):
                    batch = rows_to_insert[i : i + 200]
                    client.table("transcripts").insert(batch).execute()
        except Exception as exc:
            logger.exception("Failed persisting transcript segments for meeting=%s: %s", meeting_id, exc)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Transcription succeeded, but storing segments in Supabase failed. Verify Phase 4 SQL migration 003 is applied.",
            ) from exc

        meeting_update: Dict[str, Any] = {
            "transcription_status": "completed",
            "transcription_error": "",
            "transcription_model": model,
            "transcription_language": language,
            "transcript_text": transcript_text,
            "transcribed_at": transcribed_at,
        }
        if duration_seconds > 0:
            meeting_update["media_duration_seconds"] = round(duration_seconds)
            meeting_update["duration_minutes"] = max(1, round(duration_seconds / 60))

        try:
            (
                client.table("meetings")
                .update(meeting_update)
                .eq("id", str(meeting_id))
                .eq("user_id", str(user.id))
                .execute()
            )
        except Exception as exc:
            logger.exception("Failed updating meeting transcription metadata for %s: %s", meeting_id, exc)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Transcript segments saved, but updating meeting status failed. Verify SQL migration 003 is applied.",
            ) from exc

        return self.get_meeting_transcription(user=user, meeting_id=meeting_id)

    def get_meeting_transcription(
        self,
        user: AuthenticatedUser,
        meeting_id: UUID,
    ) -> TranscriptionResponse:
        row = self._fetch_owned_meeting_row(user, meeting_id)
        client = _create_data_client(user, self.settings)

        try:
            seg_res = (
                client.table("transcripts")
                .select("*")
                .eq("meeting_id", str(meeting_id))
                .order("segment_order", desc=False)
                .execute()
            )
        except Exception as exc:
            logger.exception("Failed fetching transcript segments for meeting=%s: %s", meeting_id, exc)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to fetch transcript segments from Supabase.",
            ) from exc

        raw_segments: List[Dict[str, Any]] = getattr(seg_res, "data", None) or []
        segments = [
            TranscriptionSegment(
                id=str(item["id"]) if item.get("id") else None,
                segment_order=int(item.get("segment_order") or 0),
                speaker_name=str(item.get("speaker_name") or "Speaker"),
                speaker_role=str(item.get("speaker_role") or "Transcript Segment"),
                timestamp_label=str(item.get("timestamp_label") or "00:00"),
                start_ms=int(item.get("start_ms") or 0),
                end_ms=int(item.get("end_ms") or 0),
                content=str(item.get("content") or ""),
            )
            for item in raw_segments
        ]

        raw_status = str(row.get("transcription_status") or "pending").lower()
        t_status: TranscriptionStatusLiteral = (
            raw_status
            if raw_status in {"pending", "processing", "completed", "failed"}
            else "pending"
        )  # type: ignore[assignment]

        transcript_text = str(row.get("transcript_text") or "").strip()
        if not transcript_text and segments and t_status == "completed":
            transcript_text = " ".join(s.content for s in segments).strip()

        duration_sec_raw = row.get("media_duration_seconds")
        duration_sec = float(duration_sec_raw) if duration_sec_raw is not None else None

        return TranscriptionResponse(
            meeting_id=meeting_id,
            user_id=user.id,
            status=t_status,
            model=str(row.get("transcription_model") or ""),
            language=str(row.get("transcription_language") or ""),
            transcript_text=transcript_text,
            error_message=str(row.get("transcription_error") or "") or None,
            transcribed_at=str(row.get("transcribed_at")) if row.get("transcribed_at") else None,
            duration_seconds=duration_sec,
            segments=segments,
            temp_files_cleaned=True,
        )

    def get_meeting_summary_context(
        self,
        user: AuthenticatedUser,
        meeting_id: UUID,
    ) -> MeetingSummaryContext:
        row = self._fetch_owned_meeting_row(user, meeting_id)
        client = _create_data_client(user, self.settings)

        raw_status = str(row.get("summary_status") or "pending").lower()
        s_status: SummaryStatusLiteral = (
            raw_status
            if raw_status in {"pending", "processing", "completed", "failed"}
            else "pending"
        )  # type: ignore[assignment]

        raw_participants = row.get("participants") or []
        participant_names: List[str] = []
        if isinstance(raw_participants, list):
            for entry in raw_participants:
                if isinstance(entry, dict) and entry.get("name"):
                    participant_names.append(str(entry["name"]).strip())
                elif isinstance(entry, str) and entry.strip():
                    participant_names.append(entry.strip())

        transcript_text = str(row.get("transcript_text") or "").strip()
        if not transcript_text:
            try:
                seg_res = (
                    client.table("transcripts")
                    .select("timestamp_label, content, segment_order")
                    .eq("meeting_id", str(meeting_id))
                    .order("segment_order", desc=False)
                    .execute()
                )
                seg_rows: List[Dict[str, Any]] = getattr(seg_res, "data", None) or []
                lines = [
                    f"[{item.get('timestamp_label') or '00:00'}] {str(item.get('content') or '').strip()}"
                    for item in seg_rows
                    if str(item.get("content") or "").strip()
                ]
                transcript_text = "\n".join(lines).strip()
            except Exception as exc:
                logger.warning(
                    "Failed loading transcript segments for summary context on meeting=%s: %s",
                    meeting_id,
                    exc,
                )

        if not transcript_text:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Meeting has no transcript yet. Run Whisper transcription before generating an AI summary.",
            )

        return MeetingSummaryContext(
            meeting_id=meeting_id,
            user_id=user.id,
            title=str(row.get("title") or "Untitled Meeting"),
            category=str(row.get("category") or "Product"),
            participants=participant_names,
            transcript_text=transcript_text,
            summary_status=s_status,
        )

    def update_summary_status(
        self,
        user: AuthenticatedUser,
        meeting_id: UUID,
        status_value: SummaryStatusLiteral,
        error_message: str = "",
        model: Optional[str] = None,
    ) -> None:
        client = _create_data_client(user, self.settings)
        payload: Dict[str, Any] = {
            "summary_status": status_value,
            "summary_error": error_message[:1000] if error_message else "",
        }
        if model is not None:
            payload["summary_model"] = model

        try:
            (
                client.table("meetings")
                .update(payload)
                .eq("id", str(meeting_id))
                .eq("user_id", str(user.id))
                .execute()
            )
        except Exception as exc:
            logger.warning(
                "Could not update summary_status on meeting=%s (ensure migration 004 is applied): %s",
                meeting_id,
                exc,
            )

    def save_completed_summary(
        self,
        user: AuthenticatedUser,
        meeting_id: UUID,
        model: str,
        summary_output: GeminiMeetingSummaryOutput,
    ) -> SummaryResponse:
        # Re-verify ownership before modifying summaries and action_items
        self._fetch_owned_meeting_row(user, meeting_id)
        client = _create_data_client(user, self.settings)
        summarized_at = datetime.now(timezone.utc).isoformat()

        try:
            # Respect unique(meeting_id) constraint via upsert
            (
                client.table("summaries")
                .upsert(
                    {
                        "meeting_id": str(meeting_id),
                        "preview_text": summary_output.preview_text,
                        "executive_summary": summary_output.executive_summary,
                        "key_decisions": summary_output.key_decisions,
                    },
                    on_conflict="meeting_id",
                )
                .execute()
            )
        except Exception as exc:
            logger.exception("Failed upserting summary for meeting=%s: %s", meeting_id, exc)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="AI summary generated, but saving to public.summaries failed.",
            ) from exc

        try:
            # Replace ONLY previous AI-generated action items; preserve all manual items
            (
                client.table("action_items")
                .delete()
                .eq("meeting_id", str(meeting_id))
                .eq("source", "ai")
                .execute()
            )

            if summary_output.action_items:
                ai_rows = [
                    {
                        "meeting_id": str(meeting_id),
                        "task": item.task,
                        "owner_name": item.owner_name,
                        "due_date_label": item.due_date_label,
                        "completed": False,
                        "source": "ai",
                    }
                    for item in summary_output.action_items
                ]
                client.table("action_items").insert(ai_rows).execute()
        except Exception as exc:
            logger.exception("Failed persisting AI action items for meeting=%s: %s", meeting_id, exc)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Summary saved, but persisting AI action items failed. Verify Phase 5 SQL migration 004 is applied.",
            ) from exc

        try:
            (
                client.table("meetings")
                .update(
                    {
                        "summary_status": "completed",
                        "summary_error": "",
                        "summary_model": model,
                        "summarized_at": summarized_at,
                    }
                )
                .eq("id", str(meeting_id))
                .eq("user_id", str(user.id))
                .execute()
            )
        except Exception as exc:
            logger.exception("Failed updating summary metadata on meeting=%s: %s", meeting_id, exc)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Summary saved, but updating meeting summary status failed. Verify SQL migration 004 is applied.",
            ) from exc

        return self.get_meeting_summary(user=user, meeting_id=meeting_id)

    def get_meeting_summary(
        self,
        user: AuthenticatedUser,
        meeting_id: UUID,
    ) -> SummaryResponse:
        row = self._fetch_owned_meeting_row(user, meeting_id)
        client = _create_data_client(user, self.settings)

        try:
            sum_res = (
                client.table("summaries")
                .select("*")
                .eq("meeting_id", str(meeting_id))
                .maybe_single()
                .execute()
            )
            act_res = (
                client.table("action_items")
                .select("*")
                .eq("meeting_id", str(meeting_id))
                .order("created_at", desc=False)
                .execute()
            )
        except Exception as exc:
            logger.exception("Failed fetching summary/action items for meeting=%s: %s", meeting_id, exc)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to retrieve summary data from Supabase.",
            ) from exc

        sum_row: Optional[Dict[str, Any]] = getattr(sum_res, "data", None)
        act_rows: List[Dict[str, Any]] = getattr(act_res, "data", None) or []

        raw_status = str(row.get("summary_status") or "pending").lower()
        s_status: SummaryStatusLiteral = (
            raw_status
            if raw_status in {"pending", "processing", "completed", "failed"}
            else "pending"
        )  # type: ignore[assignment]

        exec_raw = (sum_row or {}).get("executive_summary") or []
        decisions_raw = (sum_row or {}).get("key_decisions") or []

        action_items: List[SummaryActionItem] = []
        for item in act_rows:
            raw_source = str(item.get("source") or "manual").lower()
            src: ActionItemSourceLiteral = "ai" if raw_source == "ai" else "manual"
            action_items.append(
                SummaryActionItem(
                    id=str(item["id"]) if item.get("id") else None,
                    task=str(item.get("task") or ""),
                    owner_name=str(item.get("owner_name") or "Unassigned"),
                    due_date_label=str(item.get("due_date_label") or "TBD"),
                    completed=bool(item.get("completed", False)),
                    source=src,
                )
            )

        return SummaryResponse(
            meeting_id=meeting_id,
            user_id=user.id,
            status=s_status,
            model=str(row.get("summary_model") or ""),
            preview_text=str((sum_row or {}).get("preview_text") or ""),
            executive_summary=[str(x) for x in exec_raw] if isinstance(exec_raw, list) else [],
            key_decisions=[str(x) for x in decisions_raw] if isinstance(decisions_raw, list) else [],
            action_items=action_items,
            error_message=str(row.get("summary_error") or "") or None,
            summarized_at=str(row.get("summarized_at")) if row.get("summarized_at") else None,
        )

    def get_meeting_qa_context(
        self,
        user: AuthenticatedUser,
        meeting_id: UUID,
    ) -> MeetingQAContext:
        """
        Verify meeting ownership and assemble transcript segments, transcript text fallback,
        meeting metadata, saved summary, and action items for grounded Q&A.
        """
        row = self._fetch_owned_meeting_row(user, meeting_id)
        client = _create_data_client(user, self.settings)

        participant_names = self._extract_participant_names(row.get("participants") or [])

        try:
            seg_res = (
                client.table("transcripts")
                .select("timestamp_label, speaker_name, content, start_ms, segment_order")
                .eq("meeting_id", str(meeting_id))
                .order("segment_order", desc=False)
                .execute()
            )
            sum_res = (
                client.table("summaries")
                .select("preview_text, executive_summary, key_decisions")
                .eq("meeting_id", str(meeting_id))
                .maybe_single()
                .execute()
            )
            act_res = (
                client.table("action_items")
                .select("id, task, owner_name, due_date_label, completed, source")
                .eq("meeting_id", str(meeting_id))
                .order("created_at", desc=False)
                .execute()
            )
        except Exception as exc:
            logger.exception("Failed loading QA context for meeting=%s: %s", meeting_id, exc)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to load meeting transcript and records from Supabase.",
            ) from exc

        seg_rows: List[Dict[str, Any]] = getattr(seg_res, "data", None) or []
        sum_row: Optional[Dict[str, Any]] = getattr(sum_res, "data", None)
        act_rows: List[Dict[str, Any]] = getattr(act_res, "data", None) or []

        segments: List[MeetingQATranscriptSegment] = []
        valid_timestamps: List[str] = []
        seen_ts: set[str] = set()

        for item in seg_rows:
            content = str(item.get("content") or "").strip()
            if not content:
                continue
            ts_label = str(item.get("timestamp_label") or "").strip()
            speaker_name = str(item.get("speaker_name") or "").strip()
            start_ms_raw = item.get("start_ms")
            start_ms = int(start_ms_raw) if isinstance(start_ms_raw, (int, float)) else None
            segments.append(
                MeetingQATranscriptSegment(
                    timestamp_label=ts_label,
                    speaker_name=speaker_name,
                    content=content,
                    start_ms=start_ms,
                )
            )
            if ts_label and ts_label not in seen_ts:
                seen_ts.add(ts_label)
                valid_timestamps.append(ts_label)

        raw_transcript_text = str(row.get("transcript_text") or "").strip()
        if not segments and not raw_transcript_text:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Meeting has no transcript yet. Run Whisper transcription before asking AI questions.",
            )

        if not valid_timestamps and raw_transcript_text:
            for match in SUPPORTING_TIMESTAMP_PATTERN.findall(raw_transcript_text):
                if match not in seen_ts:
                    seen_ts.add(match)
                    valid_timestamps.append(match)

        exec_raw = (sum_row or {}).get("executive_summary") or []
        decisions_raw = (sum_row or {}).get("key_decisions") or []

        return MeetingQAContext(
            meeting_id=meeting_id,
            user_id=user.id,
            title=str(row.get("title") or "Untitled Meeting"),
            category=str(row.get("category") or "Product"),
            date_label=str(row.get("date_label") or ""),
            participants=participant_names,
            notes=str(row.get("notes") or "").strip(),
            segments=segments,
            transcript_text=raw_transcript_text,
            valid_timestamps=valid_timestamps,
            summary_preview=str((sum_row or {}).get("preview_text") or "").strip(),
            executive_summary=[str(x).strip() for x in exec_raw if str(x).strip()]
            if isinstance(exec_raw, list)
            else [],
            key_decisions=[str(x).strip() for x in decisions_raw if str(x).strip()]
            if isinstance(decisions_raw, list)
            else [],
            action_items=self._map_action_items(act_rows),
        )
