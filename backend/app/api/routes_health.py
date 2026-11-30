from fastapi import APIRouter, Depends

from app.core.config import Settings, get_settings
from app.schemas.media import HealthResponse
from app.services.gemini_service import probe_gemini_status
from app.services.media_processor import probe_binary
from app.services.whisper_service import probe_whisper_status

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health_check(settings: Settings = Depends(get_settings)) -> HealthResponse:
    mode = settings.normalized_transcription_mode
    ffmpeg_status = probe_binary(settings.ffmpeg_path)
    ffprobe_status = probe_binary(settings.ffprobe_path)
    whisper_status = probe_whisper_status(settings)
    gemini_status = probe_gemini_status(settings)

    if mode == "browser":
        # Browser WASM transcription runs client-side; backend health only requires
        # Supabase and Gemini readiness (Render Free native Python has no ffmpeg/whisper-cli).
        is_healthy = settings.is_supabase_configured and gemini_status.configured
    else:
        is_healthy = (
            settings.is_supabase_configured
            and ffmpeg_status.available
            and ffprobe_status.available
            and whisper_status.binary_available
            and whisper_status.model_available
            and gemini_status.configured
        )

    return HealthResponse(
        status="ok" if is_healthy else "degraded",
        service=settings.app_name,
        version=settings.app_version,
        transcription_mode="browser" if mode == "browser" else "local",
        supabase_configured=settings.is_supabase_configured,
        media_bucket=settings.supabase_media_bucket,
        ffmpeg=ffmpeg_status,
        ffprobe=ffprobe_status,
        whisper=whisper_status,
        gemini=gemini_status,
    )
