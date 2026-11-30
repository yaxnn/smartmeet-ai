from types import SimpleNamespace
from typing import Any, Dict, List
from uuid import UUID

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.core.security import AuthenticatedUser, get_current_user
from app.main import app
from app.services import supabase_service as supabase_module
from app.services.supabase_service import SupabaseMeetingService, _create_data_client

USER_A = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
USER_B = UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
MEETING_B = UUID("22222222-2222-4222-8222-222222222222")


@pytest.fixture(autouse=True)
def reset_overrides():
    yield
    app.dependency_overrides.clear()


def test_secrets_excluded_from_settings_repr_and_health_response():
    service_secret = "sb_secret_super_sensitive_role_key"
    gemini_secret = "AIzaSySuperSensitiveGeminiKey"
    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="public-anon-key",
        supabase_service_role_key=service_secret,
        gemini_api_key=gemini_secret,
        transcription_mode="browser",
    )

    rendered = repr(settings)
    assert service_secret not in rendered
    assert gemini_secret not in rendered

    app.dependency_overrides[get_settings] = lambda: settings
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    body_text = res.text
    assert service_secret not in body_text
    assert gemini_secret not in body_text


def test_cors_origin_list_normalizes_slashes_and_rejects_wildcard():
    settings = Settings(
        cors_origins="https://smartmeet.vercel.app/, *, http://localhost:5173/ , ",
    )
    assert settings.cors_origin_list == [
        "https://smartmeet.vercel.app",
        "http://localhost:5173",
    ]


def test_data_client_prefers_rls_scoped_user_jwt_over_service_role(
    monkeypatch: pytest.MonkeyPatch,
):
    captured_calls: List[tuple[str, str, Any]] = []

    def fake_create_client(url: str, key: str, options: Any = None):
        captured_calls.append((url, key, options))
        return SimpleNamespace(url=url, key=key, options=options)

    monkeypatch.setattr(supabase_module, "create_client", fake_create_client)

    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="anon-public-key",
        supabase_service_role_key="service-role-secret",
    )
    user = AuthenticatedUser(
        id=USER_A,
        email="usera@example.com",
        access_token="header.payload.sig",
    )

    _create_data_client(user, settings)
    assert len(captured_calls) == 1
    assert captured_calls[0][1] == "anon-public-key"
    assert captured_calls[0][2] is not None
    assert captured_calls[0][2].headers["Authorization"] == "Bearer header.payload.sig"

    # Fallback to service-role only when anon key is absent
    captured_calls.clear()
    fallback_settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="",
        supabase_service_role_key="service-role-secret",
    )
    _create_data_client(user, fallback_settings)
    assert captured_calls[0][1] == "service-role-secret"


def test_all_protected_endpoints_require_valid_jwt():
    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="anon-key",
        supabase_service_role_key="service-role-key",
        gemini_api_key="gemini-key",
    )
    app.dependency_overrides[get_settings] = lambda: settings
    client = TestClient(app)

    protected_calls = [
        ("POST", f"/api/v1/media/process/{MEETING_B}", None),
        ("GET", f"/api/v1/transcriptions/{MEETING_B}", None),
        ("POST", f"/api/v1/transcriptions/{MEETING_B}", {}),
        ("GET", f"/api/v1/summaries/{MEETING_B}", None),
        ("POST", f"/api/v1/summaries/{MEETING_B}", {}),
        ("POST", f"/api/v1/qa/{MEETING_B}", {"question": "What happened?"}),
    ]

    for method, url, payload in protected_calls:
        res_no_auth = client.request(method, url, json=payload)
        assert res_no_auth.status_code == 401

        res_bad_jwt = client.request(
            method,
            url,
            json=payload,
            headers={"Authorization": "Bearer invalid-token"},
        )
        assert res_bad_jwt.status_code == 401


def test_service_enforces_meeting_ownership_even_under_service_role_fallback(
    monkeypatch: pytest.MonkeyPatch,
):
    meeting_b_row: Dict[str, Any] = {
        "id": str(MEETING_B),
        "user_id": str(USER_B),
        "title": "Confidential Meeting B",
        "category": "Product",
        "media_storage_bucket": "meeting-media",
        "media_storage_path": f"{USER_B}/{MEETING_B}/secret.mp3",
        "transcript_text": "Confidential transcript for B",
        "transcription_status": "completed",
        "summary_status": "completed",
    }

    class FakeQuery:
        def __init__(self, table_name: str):
            self.table_name = table_name

        def select(self, *_args, **_kwargs):
            return self

        def eq(self, *_args, **_kwargs):
            return self

        def maybe_single(self):
            return self

        def execute(self):
            if self.table_name == "meetings":
                return SimpleNamespace(data=meeting_b_row)
            return SimpleNamespace(data=[])

    class FakeAdminClient:
        def table(self, name: str):
            return FakeQuery(name)

    monkeypatch.setattr(
        supabase_module,
        "_create_data_client",
        lambda _user, _settings: FakeAdminClient(),
    )

    service = SupabaseMeetingService(
        Settings(
            supabase_url="https://example.supabase.co",
            supabase_anon_key="",
            supabase_service_role_key="service-role-fallback",
        )
    )
    user_a = AuthenticatedUser(id=USER_A, email="a@example.com", access_token="a.b.c")

    for fn in (
        lambda: service.get_owned_meeting_media(user_a, MEETING_B),
        lambda: service.get_meeting_transcription(user_a, MEETING_B),
        lambda: service.get_meeting_summary(user_a, MEETING_B),
        lambda: service.get_meeting_summary_context(user_a, MEETING_B),
        lambda: service.get_meeting_qa_context(user_a, MEETING_B),
    ):
        with pytest.raises(HTTPException) as exc_info:
            fn()
        assert exc_info.value.status_code == 403


def test_unexpected_transcription_error_does_not_persist_raw_exception(
    monkeypatch: pytest.MonkeyPatch,
):
    saved_errors: List[str] = []

    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="anon-key",
        supabase_service_role_key="sb_secret_leaked_if_in_exception",
    )
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_A, email="a@example.com", access_token="a.b.c"
    )

    monkeypatch.setattr(
        SupabaseMeetingService,
        "get_owned_meeting_media",
        lambda self, user, meeting_id: supabase_module.OwnedMeetingMedia(
            meeting_id=meeting_id,
            user_id=user.id,
            storage_bucket="meeting-media",
            storage_path=f"{user.id}/{meeting_id}/clip.mp3",
            source_filename="clip.mp3",
            media_format="MP3",
            transcription_status="pending",
        ),
    )
    monkeypatch.setattr(
        SupabaseMeetingService,
        "update_transcription_status",
        lambda self, user, meeting_id, status_value, error_message="", model=None: saved_errors.append(
            error_message
        ),
    )

    def exploding_download(self, user, media, destination_dir):
        raise RuntimeError("Internal connection error containing sb_secret_leaked_if_in_exception")

    monkeypatch.setattr(SupabaseMeetingService, "download_media_to_path", exploding_download)

    client = TestClient(app)
    res = client.post(f"/api/v1/transcriptions/{MEETING_B}", json={})
    assert res.status_code == 500
    assert "sb_secret" not in res.text
    assert saved_errors[-1] == "Unexpected error while transcribing meeting audio."
