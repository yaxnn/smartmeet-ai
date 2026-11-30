from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.summary import GeminiStatus

TranscriptionStatusLiteral = Literal["pending", "processing", "completed", "failed"]


class BinaryStatus(BaseModel):
    available: bool
    path: str
    version: Optional[str] = None


class WhisperStatus(BaseModel):
    binary_available: bool
    binary_path: str
    model_name: str
    model_path: str
    model_available: bool
    language: str


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    service: str
    version: str
    transcription_mode: Literal["local", "browser"] = "local"
    supabase_configured: bool
    media_bucket: str
    ffmpeg: BinaryStatus
    ffprobe: BinaryStatus
    whisper: Optional[WhisperStatus] = None
    gemini: Optional[GeminiStatus] = None


class SourceMediaMetadata(BaseModel):
    container_format: str
    duration_seconds: float
    size_bytes: int
    has_audio: bool
    has_video: bool
    audio_codec: Optional[str] = None
    audio_sample_rate: Optional[int] = None
    audio_channels: Optional[int] = None
    video_codec: Optional[str] = None


class NormalizedWavMetadata(BaseModel):
    format: Literal["wav"] = "wav"
    codec: str
    sample_rate_hz: int
    channels: int
    bits_per_sample: Optional[int] = None
    duration_seconds: float
    size_bytes: int


class ProcessMediaResponse(BaseModel):
    status: Literal["ready_for_transcription"] = "ready_for_transcription"
    message: str
    meeting_id: UUID
    user_id: UUID
    storage_bucket: str
    storage_path: str
    source_filename: str
    source: SourceMediaMetadata
    normalized_wav: NormalizedWavMetadata
    temp_files_cleaned: bool = True
    warnings: List[str] = Field(default_factory=list)


class TranscriptionSegment(BaseModel):
    id: Optional[str] = None
    segment_order: int
    speaker_name: str = "Speaker"
    speaker_role: str = "Transcript Segment"
    timestamp_label: str
    start_ms: int = 0
    end_ms: int = 0
    content: str


class StartTranscriptionRequest(BaseModel):
    model: Optional[str] = Field(
        default=None,
        description="Optional Whisper.cpp model name (e.g., base, tiny, small, medium).",
    )
    language: Optional[str] = Field(
        default=None,
        description="Optional language code (e.g., en, auto).",
    )


class TranscriptionResponse(BaseModel):
    meeting_id: UUID
    user_id: UUID
    status: TranscriptionStatusLiteral
    model: str = ""
    language: str = ""
    transcript_text: str = ""
    error_message: Optional[str] = None
    transcribed_at: Optional[str] = None
    duration_seconds: Optional[float] = None
    segments: List[TranscriptionSegment] = Field(default_factory=list)
    temp_files_cleaned: bool = True
