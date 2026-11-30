import json
import logging
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, status

from app.schemas.media import (
    BinaryStatus,
    NormalizedWavMetadata,
    SourceMediaMetadata,
)

logger = logging.getLogger(__name__)

SUPPORTED_MEDIA_EXTENSIONS = {".mp3", ".wav", ".m4a", ".mp4", ".mov"}
ALLOWED_CONTAINER_TOKENS = {"mp3", "wav", "mov", "mp4", "m4a", "3gp", "3g2", "mj2"}


def probe_binary(binary_path: str) -> BinaryStatus:
    """Check whether ffmpeg or ffprobe is executable and extract its first version line."""
    try:
        completed = subprocess.run(
            [binary_path, "-version"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
    except (FileNotFoundError, OSError):
        return BinaryStatus(available=False, path=binary_path, version=None)
    except subprocess.TimeoutExpired:
        return BinaryStatus(available=False, path=binary_path, version="timeout")

    if completed.returncode != 0:
        return BinaryStatus(available=False, path=binary_path, version=None)

    first_line = (completed.stdout or completed.stderr or "").splitlines()[0].strip() if (completed.stdout or completed.stderr) else None
    return BinaryStatus(available=True, path=binary_path, version=first_line)


def _run_ffprobe_json(file_path: Path, ffprobe_path: str, timeout_seconds: int) -> Dict[str, Any]:
    try:
        completed = subprocess.run(
            [
                ffprobe_path,
                "-v",
                "error",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
                str(file_path),
            ],
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
            check=False,
        )
    except FileNotFoundError as exc:
        logger.error("FFprobe binary not found at '%s'", ffprobe_path)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="FFprobe is not installed or configured on the server.",
        ) from exc
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Media inspection timed out.",
        ) from exc

    if completed.returncode != 0:
        err = (completed.stderr or "").strip() or "Unreadable media file."
        logger.warning("FFprobe rejected %s: %s", file_path.name, err)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Could not inspect media file: {err}",
        )

    try:
        return json.loads(completed.stdout)
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="FFprobe returned invalid JSON metadata.",
        ) from exc


def inspect_media_file(
    file_path: Path,
    ffprobe_path: str,
    timeout_seconds: int = 120,
) -> SourceMediaMetadata:
    """Inspect an audio/video file with FFprobe and validate format + audio track presence."""
    ext = file_path.suffix.lower()
    if ext not in SUPPORTED_MEDIA_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported file extension '{ext}'. Allowed: MP3, WAV, M4A, MP4, MOV.",
        )

    probe = _run_ffprobe_json(file_path, ffprobe_path, timeout_seconds)
    fmt: Dict[str, Any] = probe.get("format") or {}
    streams: List[Dict[str, Any]] = probe.get("streams") or []

    container_name = str(fmt.get("format_name") or "").lower()
    container_tokens = {token.strip() for token in container_name.split(",") if token.strip()}
    if container_tokens and not (container_tokens & ALLOWED_CONTAINER_TOKENS):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported media container '{container_name}'.",
        )

    audio_stream: Optional[Dict[str, Any]] = next(
        (s for s in streams if s.get("codec_type") == "audio"), None
    )
    video_stream: Optional[Dict[str, Any]] = next(
        (s for s in streams if s.get("codec_type") == "video"), None
    )

    if audio_stream is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Media file does not contain an audio stream to extract.",
        )

    raw_duration = fmt.get("duration") or audio_stream.get("duration") or 0
    try:
        duration_seconds = max(0.0, round(float(raw_duration), 3))
    except (TypeError, ValueError):
        duration_seconds = 0.0

    sample_rate_raw = audio_stream.get("sample_rate")
    channels_raw = audio_stream.get("channels")

    return SourceMediaMetadata(
        container_format=container_name or ext.lstrip("."),
        duration_seconds=duration_seconds,
        size_bytes=file_path.stat().st_size,
        has_audio=True,
        has_video=video_stream is not None,
        audio_codec=audio_stream.get("codec_name"),
        audio_sample_rate=int(sample_rate_raw) if sample_rate_raw else None,
        audio_channels=int(channels_raw) if channels_raw else None,
        video_codec=video_stream.get("codec_name") if video_stream else None,
    )


def convert_to_whisper_wav(
    input_path: Path,
    output_path: Path,
    ffmpeg_path: str,
    ffprobe_path: str,
    timeout_seconds: int = 120,
) -> NormalizedWavMetadata:
    """
    Extract audio (stripping any video track) and transcode to Whisper.cpp-compatible WAV:
    - Mono (1 channel)
    - 16 kHz sample rate
    - PCM signed 16-bit little-endian (pcm_s16le)
    """
    cmd = [
        ffmpeg_path,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(input_path),
        "-vn",
        "-acodec",
        "pcm_s16le",
        "-ar",
        "16000",
        "-ac",
        "1",
        str(output_path),
    ]

    try:
        completed = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
            check=False,
        )
    except FileNotFoundError as exc:
        logger.error("FFmpeg binary not found at '%s'", ffmpeg_path)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="FFmpeg is not installed or configured on the server.",
        ) from exc
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Audio extraction/conversion timed out.",
        ) from exc

    if completed.returncode != 0:
        err = (completed.stderr or "").strip() or "FFmpeg conversion failed."
        logger.error("FFmpeg failed for %s: %s", input_path.name, err)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"FFmpeg audio conversion failed: {err}",
        )

    if not output_path.exists() or output_path.stat().st_size <= 44:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="FFmpeg produced an empty WAV output.",
        )

    probe = _run_ffprobe_json(output_path, ffprobe_path, timeout_seconds)
    streams: List[Dict[str, Any]] = probe.get("streams") or []
    fmt: Dict[str, Any] = probe.get("format") or {}
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    if audio_stream is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Converted WAV output has no audio stream.",
        )

    codec = str(audio_stream.get("codec_name") or "")
    sample_rate = int(audio_stream.get("sample_rate") or 0)
    channels = int(audio_stream.get("channels") or 0)
    bits_raw = audio_stream.get("bits_per_sample")
    bits = int(bits_raw) if bits_raw else 16

    if codec != "pcm_s16le" or sample_rate != 16000 or channels != 1:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                f"Normalized WAV did not match Whisper specs "
                f"(got codec={codec}, rate={sample_rate}, channels={channels})."
            ),
        )

    try:
        duration_seconds = max(
            0.0, round(float(fmt.get("duration") or audio_stream.get("duration") or 0), 3)
        )
    except (TypeError, ValueError):
        duration_seconds = 0.0

    return NormalizedWavMetadata(
        format="wav",
        codec=codec,
        sample_rate_hz=sample_rate,
        channels=channels,
        bits_per_sample=bits,
        duration_seconds=duration_seconds,
        size_bytes=output_path.stat().st_size,
    )
