import logging
import tempfile
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends

from app.core.config import Settings, get_settings
from app.core.security import AuthenticatedUser, get_current_user
from app.schemas.media import ProcessMediaResponse
from app.services.media_processor import convert_to_whisper_wav, inspect_media_file
from app.services.supabase_service import SupabaseMeetingService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/media", tags=["media"])


@router.post("/process/{meeting_id}", response_model=ProcessMediaResponse)
def process_meeting_media(
    meeting_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> ProcessMediaResponse:
    """
    Verify meeting ownership, download private media from Supabase Storage into
    an ephemeral temporary directory, inspect with FFprobe, and convert audio
    to mono 16 kHz PCM 16-bit WAV suitable for Whisper.cpp.
    """
    supabase_service = SupabaseMeetingService(settings)
    owned_media = supabase_service.get_owned_meeting_media(user=user, meeting_id=meeting_id)

    logger.info(
        "Processing media for meeting=%s user=%s path=%s",
        meeting_id,
        user.id,
        owned_media.storage_path,
    )

    warnings: list[str] = []

    with tempfile.TemporaryDirectory(prefix="smartmeet_media_") as temp_dir_str:
        temp_dir = Path(temp_dir_str)
        local_source_path = supabase_service.download_media_to_path(
            user=user,
            media=owned_media,
            destination_dir=temp_dir,
        )

        source_metadata = inspect_media_file(
            file_path=local_source_path,
            ffprobe_path=settings.ffprobe_path,
            timeout_seconds=settings.processing_timeout_seconds,
        )

        output_wav_path = (temp_dir / f"{meeting_id}_whisper_16k_mono.wav").resolve()
        normalized_wav = convert_to_whisper_wav(
            input_path=local_source_path,
            output_path=output_wav_path,
            ffmpeg_path=settings.ffmpeg_path,
            ffprobe_path=settings.ffprobe_path,
            timeout_seconds=settings.processing_timeout_seconds,
        )

        if source_metadata.duration_seconds <= 0:
            warnings.append("Source container reported zero or unknown duration.")

    logger.info(
        "Completed media normalization for meeting=%s (wav=%s bytes, duration=%.2fs); temp files cleaned.",
        meeting_id,
        normalized_wav.size_bytes,
        normalized_wav.duration_seconds,
    )

    return ProcessMediaResponse(
        status="ready_for_transcription",
        message=(
            "Media inspected and normalized to mono 16 kHz PCM 16-bit WAV. "
            "Temporary files were cleaned up."
        ),
        meeting_id=meeting_id,
        user_id=user.id,
        storage_bucket=owned_media.storage_bucket,
        storage_path=owned_media.storage_path,
        source_filename=owned_media.source_filename,
        source=source_metadata,
        normalized_wav=normalized_wav,
        temp_files_cleaned=True,
        warnings=warnings,
    )
