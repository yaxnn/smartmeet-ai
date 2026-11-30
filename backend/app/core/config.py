from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Typed runtime configuration loaded from backend/.env and environment variables."""

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "SmartMeet AI Media & Transcription API"
    app_version: str = "0.4.0"
    app_env: str = "development"
    host: str = "127.0.0.1"
    port: int = 8000
    transcription_mode: str = "local"

    supabase_url: str = Field(default="")
    supabase_anon_key: str = Field(default="")
    supabase_service_role_key: str = Field(default="", repr=False)
    supabase_media_bucket: str = "meeting-media"

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    ffmpeg_path: str = "ffmpeg"
    ffprobe_path: str = "ffprobe"

    max_media_size_mb: int = 250
    processing_timeout_seconds: int = 120

    # Whisper.cpp settings (multilingual base model by default)
    whisper_cpp_path: str = "whisper-cli"
    whisper_models_dir: str = str(BACKEND_DIR / "models")
    whisper_model: str = "base"
    whisper_model_path: str = ""
    whisper_language: str = "auto"
    whisper_threads: int = 4
    whisper_timeout_seconds: int = 900

    # Gemini AI settings (kept strictly server-side; repr=False guards against accidental logging)
    gemini_api_key: str = Field(default="", repr=False)
    gemini_model: str = "gemini-2.5-flash"
    gemini_timeout_seconds: int = 60

    @property
    def cors_origin_list(self) -> List[str]:
        origins: List[str] = []
        for raw_origin in self.cors_origins.split(","):
            cleaned = raw_origin.strip().rstrip("/")
            if not cleaned or cleaned == "*":
                continue
            origins.append(cleaned)
        return origins

    @property
    def max_media_size_bytes(self) -> int:
        return max(1, self.max_media_size_mb) * 1024 * 1024

    @property
    def is_supabase_configured(self) -> bool:
        return bool(
            self.supabase_url.strip()
            and (self.supabase_service_role_key.strip() or self.supabase_anon_key.strip())
        )

    @property
    def normalized_transcription_mode(self) -> str:
        mode = (self.transcription_mode or "local").strip().lower()
        return "browser" if mode == "browser" else "local"

    @property
    def is_gemini_configured(self) -> bool:
        return bool(self.gemini_api_key.strip())

    def resolve_whisper_model_path(self, model_name: str | None = None) -> tuple[str, Path]:
        selected = (model_name or self.whisper_model or "base").strip()
        if not model_name and self.whisper_model_path.strip():
            return selected, Path(self.whisper_model_path.strip())

        filename = selected if selected.endswith(".bin") else f"ggml-{selected}.bin"
        models_dir = Path(self.whisper_models_dir.strip() or str(BACKEND_DIR / "models"))
        if not models_dir.is_absolute():
            models_dir = (BACKEND_DIR / models_dir).resolve()
        return selected, (models_dir / filename).resolve()


@lru_cache
def get_settings() -> Settings:
    return Settings()
