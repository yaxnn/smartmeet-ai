import logging
import tempfile
from pathlib import Path
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, status

from app.core.config import Settings, get_settings
from app.core.security import AuthenticatedUser, get_current_user
from app.schemas.media import StartTranscriptionRequest, TranscriptionResponse
from app.services.media_processor import convert_to_whisper_wav, inspect_media_file
from app.services.supabase_service import SupabaseMeetingService
from app.services.whisper_service import transcribe_wav_with_whisper

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/transcriptions", tags=["transcriptions"])


@router.get("/{meeting_id}", response_model=TranscriptionResponse)
def get_meeting_transcription(
    meeting_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> TranscriptionResponse:
    """Retrieve the current transcription status, full text, and segments for a meeting."""
    supabase_service = SupabaseMeetingService(settings)
    return supabase_service.get_meeting_transcription(user=user, meeting_id=meeting_id)


@router.post("/{meeting_id}", response_model=TranscriptionResponse)
def start_meeting_transcription(
    meeting_id: UUID,
    payload: Optional[StartTranscriptionRequest] = Body(default=None),
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> TranscriptionResponse:
    """
    Verify meeting ownership, download private media, normalize to 16 kHz mono
    PCM 16-bit WAV, run Whisper.cpp transcription, persist segments to Supabase,
    and clean up all temporary files.
    """
    supabase_service = SupabaseMeetingService(settings)
    owned_media = supabase_service.get_owned_meeting_media(user=user, meeting_id=meeting_id)

    if owned_media.transcription_status == "processing":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Transcription is already in progress for this meeting.",
        )

    requested_model = payload.model if payload else None
    requested_language = payload.language if payload else None
    model_name, _ = settings.resolve_whisper_model_path(requested_model)

    supabase_service.update_transcription_status(
        user=user,
        meeting_id=meeting_id,
        status_value="processing",
        error_message="",
        model=model_name,
    )

    try:
        with tempfile.TemporaryDirectory(prefix="smartmeet_whisper_") as temp_dir_str:
            temp_dir = Path(temp_dir_str)
            local_source_path = supabase_service.download_media_to_path(
                user=user,
                media=owned_media,
                destination_dir=temp_dir,
            )

            inspect_media_file(
                file_path=local_source_path,
                ffprobe_path=settings.ffprobe_path,
                timeout_seconds=settings.processing_timeout_seconds,
            )

            wav_path = (temp_dir / f"{meeting_id}_whisper_16k_mono.wav").resolve()
            normalized_wav = convert_to_whisper_wav(
                input_path=local_source_path,
                output_path=wav_path,
                ffmpeg_path=settings.ffmpeg_path,
                ffprobe_path=settings.ffprobe_path,
                timeout_seconds=settings.processing_timeout_seconds,
            )

            whisper_result = transcribe_wav_with_whisper(
                wav_path=wav_path,
                output_dir=temp_dir,
                settings=settings,
                model_override=requested_model,
                language_override=requested_language,
            )

        return supabase_service.save_completed_transcription(
            user=user,
            meeting_id=meeting_id,
            model=whisper_result.model,
            language=whisper_result.language,
            transcript_text=whisper_result.transcript_text,
            segments=whisper_result.segments,
            duration_seconds=normalized_wav.duration_seconds,
        )
    except HTTPException as exc:
        supabase_service.update_transcription_status(
            user=user,
            meeting_id=meeting_id,
            status_value="failed",
            error_message=str(exc.detail),
            model=model_name,
        )
        raise
    except Exception as exc:
        logger.exception(
            "Unexpected transcription failure for meeting=%s: %s",
            meeting_id,
            type(exc).__name__,
        )
        supabase_service.update_transcription_status(
            user=user,
            meeting_id=meeting_id,
            status_value="failed",
            error_message="Unexpected error while transcribing meeting audio.",
            model=model_name,
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unexpected error while transcribing meeting audio.",
        ) from exc
