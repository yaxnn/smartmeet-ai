from typing import Any, Dict, List
from uuid import UUID

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.core.security import AuthenticatedUser, get_current_user
from app.main import app
from app.schemas.summary import (
    GeminiActionItemOutput,
    GeminiMeetingSummaryOutput,
    SummaryActionItem,
    SummaryResponse,
)
from app.services.gemini_service import _sanitize_error_message
from app.services.supabase_service import MeetingSummaryContext, SupabaseMeetingService

USER_A = UUID("11111111-1111-4111-8111-111111111111")
USER_B = UUID("22222222-2222-4222-8222-222222222222")
MEETING_OWNED = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
MEETING_NO_TRANSCRIPT = UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
MEETING_PROCESSING = UUID("cccccccc-cccc-4ccc-8ccc-cccccccccccc")
MEETING_OTHER_USER = UUID("dddddddd-dddd-4ddd-8ddd-dddddddddddd")


@pytest.fixture(autouse=True)
def reset_overrides():
    yield
    app.dependency_overrides.clear()


def test_gemini_api_key_excluded_from_settings_repr_and_sanitized():
    secret = "AIzaSyFakeUnitTestSecretKey123456"
    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon",
        gemini_api_key=secret,
        gemini_model="gemini-2.5-flash",
    )
    assert secret not in repr(settings)
    sanitized = _sanitize_error_message(f"Request failed with key={secret}", secret)
    assert secret not in sanitized
    assert "[REDACTED]" in sanitized


def test_summaries_endpoints_require_auth():
    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon",
        gemini_api_key="test-key",
    )
    app.dependency_overrides[get_settings] = lambda: settings
    client = TestClient(app)

    assert client.get(f"/api/v1/summaries/{MEETING_OWNED}").status_code == 401
    assert client.post(f"/api/v1/summaries/{MEETING_OWNED}").status_code == 401


def test_generate_summary_requires_gemini_key(monkeypatch: pytest.MonkeyPatch):
    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon",
        gemini_api_key="",
    )

    def fake_ctx(self, user: AuthenticatedUser, meeting_id: UUID) -> MeetingSummaryContext:
        return MeetingSummaryContext(
            meeting_id=meeting_id,
            user_id=user.id,
            title="Roadmap Sync",
            category="Product",
            participants=["Elena Vance"],
            transcript_text="We decided to launch Phase 5 next week.",
            summary_status="pending",
        )

    monkeypatch.setattr(SupabaseMeetingService, "get_meeting_summary_context", fake_ctx)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_A, email="a@example.com", access_token="x.y.z"
    )

    client = TestClient(app)
    res = client.post(f"/api/v1/summaries/{MEETING_OWNED}")
    assert res.status_code == 503
    assert "GEMINI_API_KEY" in res.json()["detail"]


def test_generate_summary_preserves_manual_items_upserts_summary_and_isolates_users(
    monkeypatch: pytest.MonkeyPatch,
):
    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon",
        supabase_service_role_key="test-service",
        gemini_api_key="test-gemini-key",
        gemini_model="gemini-2.5-flash",
    )

    # In-memory simulation of Supabase tables honoring unique(meeting_id) on summaries
    # and source=('manual'|'ai') preservation on action_items.
    meetings_db: Dict[UUID, Dict[str, Any]] = {
        MEETING_OWNED: {
            "id": str(MEETING_OWNED),
            "user_id": str(USER_A),
            "title": "Q4 Architecture Review",
            "category": "Engineering",
            "participants": [{"name": "Elena Vance"}, {"name": "Marcus Chen"}],
            "transcript_text": "Elena: Let's ship Gemini summaries. Marcus: I will benchmark latency by Friday.",
            "summary_status": "pending",
            "summary_error": "",
            "summary_model": "",
            "summarized_at": None,
        },
        MEETING_NO_TRANSCRIPT: {
            "id": str(MEETING_NO_TRANSCRIPT),
            "user_id": str(USER_A),
            "title": "Empty Call",
            "category": "Product",
            "participants": [],
            "transcript_text": "",
            "summary_status": "pending",
            "summary_error": "",
            "summary_model": "",
            "summarized_at": None,
        },
        MEETING_PROCESSING: {
            "id": str(MEETING_PROCESSING),
            "user_id": str(USER_A),
            "title": "In Progress Call",
            "category": "Product",
            "participants": [],
            "transcript_text": "Hello",
            "summary_status": "processing",
            "summary_error": "",
            "summary_model": "gemini-2.5-flash",
            "summarized_at": None,
        },
        MEETING_OTHER_USER: {
            "id": str(MEETING_OTHER_USER),
            "user_id": str(USER_B),
            "title": "User B Private Sync",
            "category": "Customer",
            "participants": [],
            "transcript_text": "Private User B notes.",
            "summary_status": "completed",
            "summary_error": "",
            "summary_model": "gemini-2.5-flash",
            "summarized_at": "2026-11-28T00:00:00Z",
        },
    }

    # Pre-existing summary row (same meeting_id -> tests upsert) and both manual + stale AI action items
    summaries_db: Dict[UUID, Dict[str, Any]] = {
        MEETING_OWNED: {
            "meeting_id": str(MEETING_OWNED),
            "preview_text": "Initial manual preview",
            "executive_summary": ["Initial draft"],
            "key_decisions": [],
        }
    }
    action_items_db: Dict[UUID, List[Dict[str, Any]]] = {
        MEETING_OWNED: [
            {
                "id": "manual-1",
                "task": "Manual user follow-up (must survive regeneration)",
                "owner_name": "Elena Vance",
                "due_date_label": "Dec 01",
                "completed": True,
                "source": "manual",
            },
            {
                "id": "old-ai-1",
                "task": "Stale AI item (must be replaced)",
                "owner_name": "Marcus Chen",
                "due_date_label": "TBD",
                "completed": False,
                "source": "ai",
            },
        ]
    }

    def fake_ctx(self, user: AuthenticatedUser, meeting_id: UUID) -> MeetingSummaryContext:
        row = meetings_db.get(meeting_id)
        if not row:
            raise HTTPException(status_code=404, detail="Meeting not found.")
        if row["user_id"] != str(user.id):
            raise HTTPException(status_code=403, detail="Forbidden.")
        if not row["transcript_text"].strip():
            raise HTTPException(status_code=400, detail="Meeting has no transcript yet.")
        return MeetingSummaryContext(
            meeting_id=meeting_id,
            user_id=user.id,
            title=row["title"],
            category=row["category"],
            participants=[p["name"] for p in row["participants"]],
            transcript_text=row["transcript_text"],
            summary_status=row["summary_status"],
        )

    def fake_update_status(self, user: AuthenticatedUser, meeting_id: UUID, status_value: str, error_message: str = "", model=None):
        row = meetings_db[meeting_id]
        assert row["user_id"] == str(user.id)
        row["summary_status"] = status_value
        row["summary_error"] = error_message
        if model:
            row["summary_model"] = model

    def fake_save_summary(
        self,
        user: AuthenticatedUser,
        meeting_id: UUID,
        model: str,
        summary_output: GeminiMeetingSummaryOutput,
    ) -> SummaryResponse:
        row = meetings_db[meeting_id]
        assert row["user_id"] == str(user.id)

        # Upsert on unique(meeting_id)
        summaries_db[meeting_id] = {
            "meeting_id": str(meeting_id),
            "preview_text": summary_output.preview_text,
            "executive_summary": summary_output.executive_summary,
            "key_decisions": summary_output.key_decisions,
        }

        # Preserve manual action items; replace only AI items
        preserved_manual = [
            item for item in action_items_db.get(meeting_id, []) if item.get("source") == "manual"
        ]
        new_ai = [
            {
                "id": f"ai-{idx + 1}",
                "task": item.task,
                "owner_name": item.owner_name,
                "due_date_label": item.due_date_label,
                "completed": False,
                "source": "ai",
            }
            for idx, item in enumerate(summary_output.action_items)
        ]
        action_items_db[meeting_id] = preserved_manual + new_ai

        row["summary_status"] = "completed"
        row["summary_error"] = ""
        row["summary_model"] = model
        row["summarized_at"] = "2026-11-28T09:15:00+00:00"
        return fake_get_summary(self, user=user, meeting_id=meeting_id)

    def fake_get_summary(self, user: AuthenticatedUser, meeting_id: UUID) -> SummaryResponse:
        row = meetings_db.get(meeting_id)
        if not row:
            raise HTTPException(status_code=404, detail="Meeting not found.")
        if row["user_id"] != str(user.id):
            raise HTTPException(status_code=403, detail="Forbidden.")
        s_row = summaries_db.get(meeting_id, {})
        items = [
            SummaryActionItem(**item) for item in action_items_db.get(meeting_id, [])
        ]
        return SummaryResponse(
            meeting_id=meeting_id,
            user_id=user.id,
            status=row["summary_status"],
            model=row["summary_model"],
            preview_text=s_row.get("preview_text", ""),
            executive_summary=s_row.get("executive_summary", []),
            key_decisions=s_row.get("key_decisions", []),
            action_items=items,
            error_message=row["summary_error"] or None,
            summarized_at=row["summarized_at"],
        )

    generation_calls = {"count": 0}

    def fake_gemini(**kwargs):
        generation_calls["count"] += 1
        return (
            kwargs.get("model_override") or "gemini-2.5-flash",
            GeminiMeetingSummaryOutput(
                preview_text=f"Summary run #{generation_calls['count']} for {kwargs['meeting_title']}.",
                executive_summary=[
                    "Team aligned on shipping Gemini summary integration.",
                    "Latency benchmarking scheduled for Friday.",
                ],
                key_decisions=["Use structured JSON output via google-genai."],
                action_items=[
                    GeminiActionItemOutput(
                        task=f"Benchmark summary latency (run {generation_calls['count']})",
                        owner_name="Marcus Chen",
                        due_date_label="Friday",
                    )
                ],
            ),
        )

    monkeypatch.setattr(SupabaseMeetingService, "get_meeting_summary_context", fake_ctx)
    monkeypatch.setattr(SupabaseMeetingService, "update_summary_status", fake_update_status)
    monkeypatch.setattr(SupabaseMeetingService, "save_completed_summary", fake_save_summary)
    monkeypatch.setattr(SupabaseMeetingService, "get_meeting_summary", fake_get_summary)
    monkeypatch.setattr(
        "app.api.routes_summaries.generate_meeting_summary_with_gemini",
        fake_gemini,
    )

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_A, email="a@example.com", access_token="x.y.z"
    )

    client = TestClient(app)

    # 1. Generate summary first time
    res1 = client.post(f"/api/v1/summaries/{MEETING_OWNED}")
    assert res1.status_code == 200, res1.text
    body1 = res1.json()
    assert body1["status"] == "completed"
    assert body1["model"] == "gemini-2.5-flash"
    assert body1["preview_text"] == "Summary run #1 for Q4 Architecture Review."
    assert len(body1["key_decisions"]) == 1
    assert [i["id"] for i in body1["action_items"]] == ["manual-1", "ai-1"]
    assert body1["action_items"][0]["source"] == "manual"
    assert body1["action_items"][0]["completed"] is True
    assert body1["action_items"][1]["source"] == "ai"

    # 2. Regenerate summary -> upserts summary, replaces ONLY AI item, preserves manual item
    res2 = client.post(
        f"/api/v1/summaries/{MEETING_OWNED}",
        json={"model": "gemini-2.5-flash"},
    )
    assert res2.status_code == 200
    body2 = res2.json()
    assert body2["preview_text"] == "Summary run #2 for Q4 Architecture Review."
    assert len(body2["action_items"]) == 2
    assert body2["action_items"][0]["id"] == "manual-1"
    assert body2["action_items"][0]["task"] == "Manual user follow-up (must survive regeneration)"
    assert body2["action_items"][1]["task"] == "Benchmark summary latency (run 2)"

    # 3. GET retrieves persisted summary & action items
    res_get = client.get(f"/api/v1/summaries/{MEETING_OWNED}")
    assert res_get.status_code == 200
    assert res_get.json()["preview_text"] == "Summary run #2 for Q4 Architecture Review."

    # 4. Empty transcript returns 400
    assert client.post(f"/api/v1/summaries/{MEETING_NO_TRANSCRIPT}").status_code == 400

    # 5. Concurrent processing returns 409
    assert client.post(f"/api/v1/summaries/{MEETING_PROCESSING}").status_code == 409

    # 6. Cross-user access returns 403
    assert client.get(f"/api/v1/summaries/{MEETING_OTHER_USER}").status_code == 403
    assert client.post(f"/api/v1/summaries/{MEETING_OTHER_USER}").status_code == 403

    # 7. Health endpoint does not leak API key
    health_res = client.get("/health")
    assert health_res.status_code == 200
    assert "test-gemini-key" not in health_res.text
    assert health_res.json()["gemini"]["configured"] is True
