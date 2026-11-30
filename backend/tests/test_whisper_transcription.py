import json
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Dict, List
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.core.security import AuthenticatedUser, get_current_user
from app.main import app
from app.schemas.media import TranscriptionResponse, TranscriptionSegment
from app.services.media_processor import probe_binary
from app.services.supabase_service import OwnedMeetingMedia, SupabaseMeetingService
from app.services.whisper_service import (
    format_timestamp_ms,
    parse_whisper_json_output,
    transcribe_wav_with_whisper,
)

USER_A = UUID("11111111-1111-4111-8111-111111111111")
USER_B = UUID("22222222-2222-4222-8222-222222222222")
MEETING_MP3 = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
MEETING_MP4 = UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
MEETING_OTHER = UUID("cccccccc-cccc-4ccc-8ccc-cccccccccccc")


def _generate_english_like_audio(path: Path, ffmpeg_path: str, is_video: bool) -> None:
    if is_video:
        cmd = [
            ffmpeg_path,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=160x90:r=10:d=1.5",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=48000:duration=1.5",
            "-ac",
            "2",
            "-c:v",
            "mpeg4",
            "-c:a",
            "aac",
            "-shortest",
            str(path),
        ]
    else:
        cmd = [
            ffmpeg_path,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=44100:duration=1.5",
            "-ac",
            "2",
            "-c:a",
            "libmp3lame",
            str(path),
        ]
    subprocess.run(cmd, check=True, capture_output=True)


@pytest.fixture(autouse=True)
def reset_overrides():
    yield
    app.dependency_overrides.clear()


def test_timestamp_formatting():
    assert format_timestamp_ms(0) == "00:00"
    assert format_timestamp_ms(4500) == "00:04"
    assert format_timestamp_ms(84000) == "01:24"
    assert format_timestamp_ms(3661000) == "1:01:01"


def test_parse_whisper_json_output(tmp_path: Path):
    json_file = tmp_path / "sample.json"
    json_file.write_text(
        json.dumps(
            {
                "result": {"language": "en"},
                "transcription": [
                    {
                        "timestamps": {"from": "00:00:00,000", "to": "00:00:02,400"},
                        "offsets": {"from": 0, "to": 2400},
                        "text": " Welcome to the Q4 roadmap meeting.",
                    },
                    {
                        "timestamps": {"from": "00:00:02,400", "to": "00:00:05,100"},
                        "offsets": {"from": 2400, "to": 5100},
                        "text": " Let's review action items first.",
                    },
                ],
            }
        ),
        encoding="utf-8",
    )

    parsed = parse_whisper_json_output(json_file, model_name="base", fallback_language="auto")
    assert parsed.model == "base"
    assert parsed.language == "en"
    assert parsed.transcript_text == "Welcome to the Q4 roadmap meeting. Let's review action items first."
    assert len(parsed.segments) == 2
    assert parsed.segments[0].timestamp_label == "00:00"
    assert parsed.segments[0].start_ms == 0
    assert parsed.segments[0].end_ms == 2400
    assert parsed.segments[1].timestamp_label == "00:02"
    assert parsed.segments[1].segment_order == 1


def test_missing_whisper_model_raises_503(tmp_path: Path):
    from fastapi import HTTPException

    wav_file = tmp_path / "audio.wav"
    wav_file.write_bytes(b"RIFF" + b"\x00" * 100)
    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon",
        whisper_models_dir=str(tmp_path / "models"),
        whisper_model="base",
        whisper_model_path="",
    )

    with pytest.raises(HTTPException) as exc_info:
        transcribe_wav_with_whisper(wav_file, tmp_path, settings)

    assert exc_info.value.status_code == 503
    assert "ggml-base.bin" in str(exc_info.value.detail)


def test_whisper_timeout_raises_504(tmp_path: Path):
    from fastapi import HTTPException

    models_dir = tmp_path / "models"
    models_dir.mkdir()
    (models_dir / "ggml-base.bin").write_bytes(b"fake-ggml-model")
    wav_file = tmp_path / "audio.wav"
    wav_file.write_bytes(b"RIFF" + b"\x00" * 100)

    slow_script = tmp_path / "slow_whisper.py"
    slow_script.write_text("import time; time.sleep(5)", encoding="utf-8")

    # Wrap python script in a .bat on Windows so subprocess.run can execute it directly
    bat_runner = tmp_path / "slow_whisper.bat"
    bat_runner.write_text(f'@echo off\n"{sys.executable}" "{slow_script}" %*\n', encoding="utf-8")

    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon",
        whisper_cpp_path=str(bat_runner),
        whisper_models_dir=str(models_dir),
        whisper_model="base",
        whisper_model_path="",
        whisper_timeout_seconds=1,
    )

    with pytest.raises(HTTPException) as exc_info:
        transcribe_wav_with_whisper(wav_file, tmp_path, settings)

    assert exc_info.value.status_code == 504


def test_end_to_end_transcription_mp3_mp4_persistence_and_isolation(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
):
    from app.core.config import get_settings as real_get_settings

    env_settings = real_get_settings()
    ffmpeg_path = env_settings.ffmpeg_path
    ffprobe_path = env_settings.ffprobe_path

    if not probe_binary(ffmpeg_path).available or not probe_binary(ffprobe_path).available:
        pytest.skip("FFmpeg/FFprobe binaries are not configured on this machine.")

    models_dir = tmp_path / "models"
    models_dir.mkdir()
    (models_dir / "ggml-base.bin").write_bytes(b"mock-base-model")
    (models_dir / "ggml-small.bin").write_bytes(b"mock-small-model")

    # Fake whisper-cli executable that verifies normalized WAV args and emits Whisper.cpp JSON
    fake_whisper_py = tmp_path / "fake_whisper.py"
    fake_whisper_py.write_text(
        """
import json, sys
from pathlib import Path

args = sys.argv[1:]
wav_file = Path(args[args.index("-f") + 1])
out_prefix = args[args.index("-of") + 1]
model_file = Path(args[args.index("-m") + 1])
assert wav_file.is_file(), "WAV input missing"
assert model_file.is_file(), "Model file missing"

Path(f"{out_prefix}.json").write_text(
    json.dumps({
        "result": {"language": "en"},
        "transcription": [
            {
                "timestamps": {"from": "00:00:00,000", "to": "00:00:00,800"},
                "offsets": {"from": 0, "to": 800},
                "text": " Good morning team, let's begin the meeting."
            },
            {
                "timestamps": {"from": "00:00:00,800", "to": "00:00:01,500"},
                "offsets": {"from": 800, "to": 1500},
                "text": " Phase four Whisper integration is verified."
            }
        ]
    }),
    encoding="utf-8"
)
""",
        encoding="utf-8",
    )
    fake_whisper_bat = tmp_path / "whisper-cli.bat"
    fake_whisper_bat.write_text(
        f'@echo off\n"{sys.executable}" "{fake_whisper_py}" %*\n',
        encoding="utf-8",
    )

    test_settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon-key",
        supabase_service_role_key="test-service-role-key",
        supabase_media_bucket="meeting-media",
        ffmpeg_path=ffmpeg_path,
        ffprobe_path=ffprobe_path,
        whisper_cpp_path=str(fake_whisper_bat),
        whisper_models_dir=str(models_dir),
        whisper_model="base",
        whisper_model_path="",
        whisper_language="auto",
    )

    mp3_file = tmp_path / "english_short.mp3"
    mp4_file = tmp_path / "english_video.mp4"
    _generate_english_like_audio(mp3_file, ffmpeg_path, is_video=False)
    _generate_english_like_audio(mp4_file, ffmpeg_path, is_video=True)

    store: Dict[UUID, dict] = {
        MEETING_MP3: {
            "user_id": USER_A,
            "filename": "english_short.mp3",
            "blob": mp3_file.read_bytes(),
            "format": "MP3",
            "status": "pending",
            "model": "",
            "language": "",
            "transcript_text": "",
            "segments": [],
            "error": None,
        },
        MEETING_MP4: {
            "user_id": USER_A,
            "filename": "english_video.mp4",
            "blob": mp4_file.read_bytes(),
            "format": "MP4",
            "status": "pending",
            "model": "",
            "language": "",
            "transcript_text": "",
            "segments": [],
            "error": None,
        },
        MEETING_OTHER: {
            "user_id": USER_B,
            "filename": "private_b.mp3",
            "blob": mp3_file.read_bytes(),
            "format": "MP3",
            "status": "completed",
            "model": "base",
            "language": "en",
            "transcript_text": "Confidential User B transcript",
            "segments": [
                TranscriptionSegment(
                    id="seg-b-1",
                    segment_order=0,
                    timestamp_label="00:00",
                    start_ms=0,
                    end_ms=1000,
                    content="Confidential User B transcript",
                )
            ],
            "error": None,
        },
    }

    from fastapi import HTTPException

    def fake_get_owned(self, user: AuthenticatedUser, meeting_id: UUID) -> OwnedMeetingMedia:
        rec = store.get(meeting_id)
        if not rec:
            raise HTTPException(status_code=404, detail="Meeting not found or access denied.")
        if rec["user_id"] != user.id:
            raise HTTPException(status_code=403, detail="Forbidden.")
        return OwnedMeetingMedia(
            meeting_id=meeting_id,
            user_id=user.id,
            storage_bucket="meeting-media",
            storage_path=f"{user.id}/{meeting_id}/{rec['filename']}",
            source_filename=rec["filename"],
            media_format=rec["format"],
            transcription_status=rec["status"],
        )

    def fake_download(self, user: AuthenticatedUser, media: OwnedMeetingMedia, destination_dir: Path) -> Path:
        rec = store[media.meeting_id]
        target = destination_dir / rec["filename"]
        target.write_bytes(rec["blob"])
        return target

    def fake_update_status(self, user: AuthenticatedUser, meeting_id: UUID, status_value: str, error_message: str = "", model=None):
        rec = store[meeting_id]
        assert rec["user_id"] == user.id
        rec["status"] = status_value
        rec["error"] = error_message or None
        if model:
            rec["model"] = model

    def fake_save_completed(
        self,
        user: AuthenticatedUser,
        meeting_id: UUID,
        model: str,
        language: str,
        transcript_text: str,
        segments: List[TranscriptionSegment],
        duration_seconds: float,
    ) -> TranscriptionResponse:
        rec = store[meeting_id]
        assert rec["user_id"] == user.id
        rec["status"] = "completed"
        rec["model"] = model
        rec["language"] = language
        rec["transcript_text"] = transcript_text
        rec["segments"] = segments
        rec["duration_seconds"] = duration_seconds
        return fake_get_transcription(self, user=user, meeting_id=meeting_id)

    def fake_get_transcription(self, user: AuthenticatedUser, meeting_id: UUID) -> TranscriptionResponse:
        rec = store.get(meeting_id)
        if not rec:
            raise HTTPException(status_code=404, detail="Meeting not found.")
        if rec["user_id"] != user.id:
            raise HTTPException(status_code=403, detail="Forbidden.")
        return TranscriptionResponse(
            meeting_id=meeting_id,
            user_id=user.id,
            status=rec["status"],
            model=rec["model"],
            language=rec["language"],
            transcript_text=rec["transcript_text"],
            error_message=rec["error"],
            duration_seconds=rec.get("duration_seconds"),
            segments=rec["segments"],
            temp_files_cleaned=True,
        )

    monkeypatch.setattr(SupabaseMeetingService, "get_owned_meeting_media", fake_get_owned)
    monkeypatch.setattr(SupabaseMeetingService, "download_media_to_path", fake_download)
    monkeypatch.setattr(SupabaseMeetingService, "update_transcription_status", fake_update_status)
    monkeypatch.setattr(SupabaseMeetingService, "save_completed_transcription", fake_save_completed)
    monkeypatch.setattr(SupabaseMeetingService, "get_meeting_transcription", fake_get_transcription)

    app.dependency_overrides[get_settings] = lambda: test_settings
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_A, email="a@example.com", access_token="x.y.z"
    )

    client = TestClient(app)

    # 1. Before running, GET returns pending
    res_pending = client.get(f"/api/v1/transcriptions/{MEETING_MP3}")
    assert res_pending.status_code == 200
    assert res_pending.json()["status"] == "pending"

    # 2. POST MP3 transcription (default base model)
    res_mp3 = client.post(f"/api/v1/transcriptions/{MEETING_MP3}")
    assert res_mp3.status_code == 200, res_mp3.text
    mp3_data = res_mp3.json()
    assert mp3_data["status"] == "completed"
    assert mp3_data["model"] == "base"
    assert mp3_data["language"] == "en"
    assert len(mp3_data["segments"]) == 2
    assert mp3_data["segments"][0]["timestamp_label"] == "00:00"
    assert mp3_data["segments"][1]["start_ms"] == 800
    assert "Good morning team" in mp3_data["transcript_text"]

    # 3. GET retrieves persisted segments
    res_get = client.get(f"/api/v1/transcriptions/{MEETING_MP3}")
    assert res_get.status_code == 200
    assert len(res_get.json()["segments"]) == 2

    # 4. POST MP4 video audio extraction + configurable model ('small')
    res_mp4 = client.post(
        f"/api/v1/transcriptions/{MEETING_MP4}",
        json={"model": "small", "language": "en"},
    )
    assert res_mp4.status_code == 200, res_mp4.text
    assert res_mp4.json()["status"] == "completed"
    assert res_mp4.json()["model"] == "small"
    assert len(res_mp4.json()["segments"]) == 2

    # 5. Unauthorized user A cannot GET or POST user B's meeting transcript
    assert client.get(f"/api/v1/transcriptions/{MEETING_OTHER}").status_code == 403
    assert client.post(f"/api/v1/transcriptions/{MEETING_OTHER}").status_code == 403
