import subprocess
import tempfile
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.core.security import AuthenticatedUser, get_current_user
from app.main import app
from app.services.media_processor import probe_binary
from app.services.supabase_service import OwnedMeetingMedia, SupabaseMeetingService

USER_A = UUID("11111111-1111-4111-8111-111111111111")
USER_B = UUID("22222222-2222-4222-8222-222222222222")
MEETING_MP3 = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
MEETING_MP4 = UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
MEETING_OTHER_USER = UUID("cccccccc-cccc-4ccc-8ccc-cccccccccccc")
MEETING_MISSING = UUID("dddddddd-dddd-4ddd-8ddd-dddddddddddd")


def _generate_sample_mp3(path: Path, ffmpeg_path: str) -> None:
    subprocess.run(
        [
            ffmpeg_path,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=44100:duration=1.2",
            "-ac",
            "2",
            "-c:a",
            "libmp3lame",
            str(path),
        ],
        check=True,
        capture_output=True,
    )


def _generate_sample_mp4(path: Path, ffmpeg_path: str) -> None:
    subprocess.run(
        [
            ffmpeg_path,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=160x90:r=10:d=1.2",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=520:sample_rate=48000:duration=1.2",
            "-ac",
            "2",
            "-c:v",
            "mpeg4",
            "-c:a",
            "aac",
            "-shortest",
            str(path),
        ],
        check=True,
        capture_output=True,
    )


@pytest.fixture
def test_settings() -> Settings:
    from app.core.config import get_settings as real_get_settings

    env_settings = real_get_settings()
    return Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon-key",
        supabase_service_role_key="test-service-role-key",
        supabase_media_bucket="meeting-media",
        ffmpeg_path=env_settings.ffmpeg_path,
        ffprobe_path=env_settings.ffprobe_path,
    )


@pytest.fixture(autouse=True)
def reset_overrides():
    yield
    app.dependency_overrides.clear()


def test_health_endpoint(test_settings: Settings):
    app.dependency_overrides[get_settings] = lambda: test_settings
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["media_bucket"] == "meeting-media"
    assert body["supabase_configured"] is True
    assert body["transcription_mode"] == "local"
    assert "ffmpeg" in body
    assert "ffprobe" in body


def test_health_endpoint_browser_mode_ignores_missing_local_binaries():
    browser_settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon-key",
        gemini_api_key="test-gemini-key",
        transcription_mode="browser",
        ffmpeg_path="nonexistent-ffmpeg-binary",
        ffprobe_path="nonexistent-ffprobe-binary",
        whisper_cpp_path="nonexistent-whisper-binary",
        whisper_model_path="",
    )
    app.dependency_overrides[get_settings] = lambda: browser_settings
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["transcription_mode"] == "browser"
    assert body["ffmpeg"]["available"] is False
    assert body["whisper"]["binary_available"] is False
    assert body["status"] == "ok"


def test_health_endpoint_browser_mode_degraded_without_gemini_key():
    browser_settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon-key",
        gemini_api_key="",
        transcription_mode="browser",
    )
    app.dependency_overrides[get_settings] = lambda: browser_settings
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "degraded"


def test_process_requires_auth_header(test_settings: Settings):
    app.dependency_overrides[get_settings] = lambda: test_settings
    client = TestClient(app)
    res = client.post(f"/api/v1/media/process/{MEETING_MP3}")
    assert res.status_code == 401


def test_process_rejects_invalid_bearer_token(test_settings: Settings):
    app.dependency_overrides[get_settings] = lambda: test_settings
    client = TestClient(app)
    res = client.post(
        f"/api/v1/media/process/{MEETING_MP3}",
        headers={"Authorization": "Bearer not-a-jwt"},
    )
    assert res.status_code == 401


def test_process_rejects_invalid_meeting_uuid(test_settings: Settings):
    app.dependency_overrides[get_settings] = lambda: test_settings
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_A, email="a@example.com", access_token="x.y.z"
    )
    client = TestClient(app)
    res = client.post("/api/v1/media/process/not-a-valid-uuid")
    assert res.status_code == 422


def test_path_traversal_blocked():
    from fastapi import HTTPException
    from app.services.supabase_service import validate_meeting_storage_path

    for bad_path in [
        f"{USER_A}/{MEETING_MP3}/../../secret.mp3",
        f"/{USER_A}/{MEETING_MP3}/call.mp3",
        f"{USER_B}/{MEETING_MP3}/call.mp3",
        f"{USER_A}/{MEETING_MP3}/sub/call.mp3",
        f"{USER_A}/{MEETING_MP3}/script.exe",
        "",
    ]:
        with pytest.raises(HTTPException):
            validate_meeting_storage_path(bad_path, USER_A, MEETING_MP3)


def test_mp3_and_mp4_conversion_and_ownership_checks(
    monkeypatch: pytest.MonkeyPatch,
    test_settings: Settings,
):
    if not probe_binary(test_settings.ffmpeg_path).available or not probe_binary(test_settings.ffprobe_path).available:
        pytest.skip("FFmpeg/FFprobe binaries are not installed on PATH in this environment.")

    with tempfile.TemporaryDirectory() as media_fixtures:
        fixture_dir = Path(media_fixtures)
        mp3_path = fixture_dir / "sample.mp3"
        mp4_path = fixture_dir / "sample.mp4"
        _generate_sample_mp3(mp3_path, test_settings.ffmpeg_path)
        _generate_sample_mp4(mp4_path, test_settings.ffmpeg_path)

        mp3_bytes = mp3_path.read_bytes()
        mp4_bytes = mp4_path.read_bytes()

    records = {
        MEETING_MP3: (USER_A, "sample.mp3", mp3_bytes, "MP3"),
        MEETING_MP4: (USER_A, "sample.mp4", mp4_bytes, "MP4"),
        MEETING_OTHER_USER: (USER_B, "private.mp3", mp3_bytes, "MP3"),
    }

    def fake_get_owned(self, user: AuthenticatedUser, meeting_id: UUID) -> OwnedMeetingMedia:
        from fastapi import HTTPException

        if meeting_id not in records:
            raise HTTPException(status_code=404, detail="Meeting not found or access denied.")
        owner_id, filename, _blob, fmt = records[meeting_id]
        if owner_id != user.id:
            raise HTTPException(status_code=403, detail="You do not have permission to process this meeting.")
        return OwnedMeetingMedia(
            meeting_id=meeting_id,
            user_id=owner_id,
            storage_bucket="meeting-media",
            storage_path=f"{owner_id}/{meeting_id}/{filename}",
            source_filename=filename,
            media_format=fmt,
            transcription_status="pending",
        )

    def fake_download(self, user: AuthenticatedUser, media: OwnedMeetingMedia, destination_dir: Path) -> Path:
        _owner_id, filename, blob, _fmt = records[media.meeting_id]
        target = destination_dir / filename
        target.write_bytes(blob)
        return target

    monkeypatch.setattr(SupabaseMeetingService, "get_owned_meeting_media", fake_get_owned)
    monkeypatch.setattr(SupabaseMeetingService, "download_media_to_path", fake_download)

    app.dependency_overrides[get_settings] = lambda: test_settings
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_A, email="a@example.com", access_token="x.y.z"
    )

    client = TestClient(app)

    # 1. Process MP3 -> Mono, 16 kHz, PCM 16-bit WAV
    res_mp3 = client.post(f"/api/v1/media/process/{MEETING_MP3}")
    assert res_mp3.status_code == 200, res_mp3.text
    body_mp3 = res_mp3.json()
    assert body_mp3["status"] == "ready_for_transcription"
    assert body_mp3["temp_files_cleaned"] is True
    assert body_mp3["normalized_wav"]["codec"] == "pcm_s16le"
    assert body_mp3["normalized_wav"]["sample_rate_hz"] == 16000
    assert body_mp3["normalized_wav"]["channels"] == 1
    assert body_mp3["normalized_wav"]["bits_per_sample"] == 16
    assert body_mp3["source"]["has_audio"] is True
    assert body_mp3["source"]["has_video"] is False

    # 2. Extract audio from MP4 -> Mono, 16 kHz, PCM 16-bit WAV
    res_mp4 = client.post(f"/api/v1/media/process/{MEETING_MP4}")
    assert res_mp4.status_code == 200, res_mp4.text
    body_mp4 = res_mp4.json()
    assert body_mp4["source"]["has_audio"] is True
    assert body_mp4["source"]["has_video"] is True
    assert body_mp4["normalized_wav"]["codec"] == "pcm_s16le"
    assert body_mp4["normalized_wav"]["sample_rate_hz"] == 16000
    assert body_mp4["normalized_wav"]["channels"] == 1
    assert body_mp4["normalized_wav"]["bits_per_sample"] == 16

    # 3. Unauthorized access to another user's meeting -> 403
    res_forbidden = client.post(f"/api/v1/media/process/{MEETING_OTHER_USER}")
    assert res_forbidden.status_code == 403

    # 4. Non-existent meeting -> 404
    res_missing = client.post(f"/api/v1/media/process/{MEETING_MISSING}")
    assert res_missing.status_code == 404
