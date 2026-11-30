import json
import logging
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, status

from app.core.config import Settings
from app.schemas.media import TranscriptionSegment, WhisperStatus

logger = logging.getLogger(__name__)

SAFE_MODEL_PATTERN = re.compile(r"^[A-Za-z0-9._-]+$")
SAFE_LANGUAGE_PATTERN = re.compile(r"^(auto|[a-zA-Z]{2,5})$")


@dataclass(frozen=True)
class WhisperTranscriptionOutput:
    model: str
    language: str
    transcript_text: str
    segments: List[TranscriptionSegment]


def validate_model_name(model_name: str) -> str:
    cleaned = model_name.strip()
    if not cleaned or ".." in cleaned or not SAFE_MODEL_PATTERN.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid Whisper model name.",
        )
    return cleaned


def validate_language_code(language: str) -> str:
    cleaned = language.strip().lower()
    if not cleaned or not SAFE_LANGUAGE_PATTERN.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid Whisper language code. Use 'auto' or an ISO language code such as 'en'.",
        )
    return cleaned


def format_timestamp_ms(ms: int) -> str:
    total_seconds = max(0, int(ms // 1000))
    hours = total_seconds // 3600
    minutes = (total_seconds % 3600) // 60
    seconds = total_seconds % 60
    if hours > 0:
        return f"{hours}:{minutes:02d}:{seconds:02d}"
    return f"{minutes:02d}:{seconds:02d}"


def parse_timestamp_str_to_ms(raw: str) -> int:
    match = re.match(r"^\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*$", raw or "")
    if not match:
        return 0
    hh, mm, ss, ms = (int(group) for group in match.groups())
    return ((hh * 3600) + (mm * 60) + ss) * 1000 + ms


def probe_whisper_binary(whisper_cli_path: str) -> bool:
    try:
        completed = subprocess.run(
            [whisper_cli_path, "-h"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        return completed.returncode == 0 or bool(
            (completed.stdout or completed.stderr or "").strip()
        )
    except (FileNotFoundError, OSError, subprocess.TimeoutExpired):
        return False


def probe_whisper_status(settings: Settings) -> WhisperStatus:
    model_name, model_path = settings.resolve_whisper_model_path()
    return WhisperStatus(
        binary_available=probe_whisper_binary(settings.whisper_cpp_path),
        binary_path=settings.whisper_cpp_path,
        model_name=model_name,
        model_path=str(model_path),
        model_available=model_path.is_file(),
        language=settings.whisper_language,
    )


def parse_whisper_json_output(
    json_path: Path,
    model_name: str,
    fallback_language: str,
) -> WhisperTranscriptionOutput:
    if not json_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Whisper.cpp finished without producing a JSON transcript file.",
        )

    try:
        payload: Dict[str, Any] = json.loads(json_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to parse Whisper.cpp JSON output: {exc}",
        ) from exc

    result_block = payload.get("result") or {}
    params_block = payload.get("params") or {}
    detected_language = str(
        result_block.get("language")
        or params_block.get("language")
        or fallback_language
        or "auto"
    ).strip()

    raw_segments = payload.get("transcription") or []
    segments: List[TranscriptionSegment] = []
    text_parts: List[str] = []

    for idx, item in enumerate(raw_segments):
        text = str(item.get("text") or "").strip()
        if not text:
            continue

        offsets = item.get("offsets") or {}
        timestamps = item.get("timestamps") or {}

        raw_start = offsets.get("from")
        raw_end = offsets.get("to")
        start_ms = (
            max(0, int(raw_start))
            if raw_start is not None
            else parse_timestamp_str_to_ms(str(timestamps.get("from") or ""))
        )
        end_ms = (
            max(start_ms, int(raw_end))
            if raw_end is not None
            else max(start_ms, parse_timestamp_str_to_ms(str(timestamps.get("to") or "")))
        )

        segments.append(
            TranscriptionSegment(
                segment_order=len(segments),
                speaker_name="Speaker",
                speaker_role="Whisper Transcript",
                timestamp_label=format_timestamp_ms(start_ms),
                start_ms=start_ms,
                end_ms=end_ms,
                content=text,
            )
        )
        text_parts.append(text)

    return WhisperTranscriptionOutput(
        model=model_name,
        language=detected_language,
        transcript_text=" ".join(text_parts).strip(),
        segments=segments,
    )


def transcribe_wav_with_whisper(
    wav_path: Path,
    output_dir: Path,
    settings: Settings,
    model_override: Optional[str] = None,
    language_override: Optional[str] = None,
) -> WhisperTranscriptionOutput:
    """
    Run Whisper.cpp CLI against a normalized 16 kHz mono PCM16 WAV file
    and return structured timestamped transcript segments.
    """
    if not wav_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Normalized WAV file missing before Whisper transcription.",
        )

    validated_model = (
        validate_model_name(model_override) if model_override else None
    )
    model_name, model_path = settings.resolve_whisper_model_path(validated_model)
    language = validate_language_code(language_override or settings.whisper_language)

    if not model_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                f"Whisper model file not found at '{model_path}'. "
                f"Download ggml-{model_name}.bin into your WHISPER_MODELS_DIR or set WHISPER_MODEL_PATH."
            ),
        )

    output_prefix = (output_dir / "whisper_transcript").resolve()
    json_output_path = Path(f"{output_prefix}.json")
    threads = max(1, min(32, int(settings.whisper_threads)))

    cmd = [
        settings.whisper_cpp_path,
        "-m",
        str(model_path),
        "-f",
        str(wav_path),
        "-l",
        language,
        "-t",
        str(threads),
        "-oj",
        "-of",
        str(output_prefix),
    ]

    logger.info(
        "Running Whisper.cpp model=%s language=%s threads=%d wav=%s",
        model_name,
        language,
        threads,
        wav_path.name,
    )

    try:
        completed = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=settings.whisper_timeout_seconds,
            check=False,
        )
    except FileNotFoundError as exc:
        logger.error("Whisper.cpp binary not found at '%s'", settings.whisper_cpp_path)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                f"Whisper.cpp binary not found at '{settings.whisper_cpp_path}'. "
                "Install whisper.cpp and configure WHISPER_CPP_PATH in backend/.env."
            ),
        ) from exc
    except subprocess.TimeoutExpired as exc:
        logger.error("Whisper.cpp timed out after %ss", settings.whisper_timeout_seconds)
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=(
                f"Transcription timed out after {settings.whisper_timeout_seconds}s. "
                "For very long recordings, increase WHISPER_TIMEOUT_SECONDS or choose a faster model."
            ),
        ) from exc

    if completed.returncode != 0:
        err = (completed.stderr or completed.stdout or "").strip() or "Whisper.cpp exited with an error."
        logger.error("Whisper.cpp failed (code=%s): %s", completed.returncode, err)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Whisper.cpp transcription failed: {err}",
        )

    return parse_whisper_json_output(
        json_path=json_output_path,
        model_name=model_name,
        fallback_language=language,
    )
