from typing import Any, Dict, List
from uuid import UUID

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.core.security import AuthenticatedUser, get_current_user
from app.main import app
from app.schemas.qa import GeminiMeetingAnswerOutput
from app.schemas.summary import SummaryActionItem
from app.services.gemini_service import (
    _filter_valid_timestamps,
    _prepare_qa_transcript_context,
    answer_meeting_question_with_gemini,
)
from app.services.supabase_service import (
    MeetingQAContext,
    MeetingQATranscriptSegment,
    SupabaseMeetingService,
)

USER_A = UUID("11111111-1111-4111-8111-111111111111")
USER_B = UUID("22222222-2222-4222-8222-222222222222")
MEETING_OWNED = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
MEETING_NO_TRANSCRIPT = UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
MEETING_OTHER_USER = UUID("dddddddd-dddd-4ddd-8ddd-dddddddddddd")


@pytest.fixture(autouse=True)
def reset_overrides():
    yield
    app.dependency_overrides.clear()


def test_qa_endpoint_requires_auth():
    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon",
        gemini_api_key="test-key",
    )
    app.dependency_overrides[get_settings] = lambda: settings
    client = TestClient(app)

    res = client.post(
        f"/api/v1/qa/{MEETING_OWNED}",
        json={"question": "What did we decide?"},
    )
    assert res.status_code == 401


def test_qa_requires_gemini_key(monkeypatch: pytest.MonkeyPatch):
    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon",
        gemini_api_key="",
    )

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_A, email="a@example.com", access_token="x.y.z"
    )

    client = TestClient(app)
    res = client.post(
        f"/api/v1/qa/{MEETING_OWNED}",
        json={"question": "What did we decide?"},
    )
    assert res.status_code == 503
    assert "GEMINI_API_KEY" in res.json()["detail"]


def test_filter_valid_timestamps_drops_invented_timestamps():
    valid = ["00:12", "01:45", "03:10"]
    raw = ["[01:45]", "99:99", "00:12", "01:45", "05:00", "03:10 (launch)"]
    assert _filter_valid_timestamps(raw, valid) == ["01:45", "00:12", "03:10"]


def test_prepare_qa_transcript_context_flags_long_transcripts_explicitly():
    segments = [
        MeetingQATranscriptSegment(
            timestamp_label=f"00:{idx:02d}",
            speaker_name="Elena",
            content=f"Segment {idx}: " + ("general architecture alignment discussion " * 6),
        )
        for idx in range(25)
    ]
    segments[12] = MeetingQATranscriptSegment(
        timestamp_label="00:12",
        speaker_name="Marcus",
        content="We agreed to target PostgreSQL read replicas for Q4 scaling.",
    )

    prepared, truncated, note = _prepare_qa_transcript_context(
        segments=segments,
        transcript_text="",
        question="What database scaling decision was made?",
        max_chars=900,
    )

    assert truncated is True
    assert note is not None
    assert "omitted" in note.lower()
    assert "OMITTED" in prepared
    assert "[00:12]" in prepared
    assert "PostgreSQL read replicas" in prepared


def test_qa_endpoint_ownership_grounded_answer_citations_and_unfound(
    monkeypatch: pytest.MonkeyPatch,
):
    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon",
        supabase_service_role_key="test-service",
        gemini_api_key="test-gemini-secret",
        gemini_model="gemini-2.5-flash",
    )

    contexts: Dict[UUID, MeetingQAContext] = {
        MEETING_OWNED: MeetingQAContext(
            meeting_id=MEETING_OWNED,
            user_id=USER_A,
            title="Q4 Planning",
            category="Product",
            date_label="Nov 28, 2026",
            participants=["Elena Vance", "Marcus Chen"],
            notes="Focus on mobile upload reliability.",
            segments=[
                MeetingQATranscriptSegment(
                    timestamp_label="00:15",
                    speaker_name="Elena Vance",
                    content="We decided to launch the mobile uploader in December.",
                ),
                MeetingQATranscriptSegment(
                    timestamp_label="01:10",
                    speaker_name="Marcus Chen",
                    content="I will complete load testing by next Friday.",
                ),
            ],
            transcript_text="[00:15] Elena Vance: We decided to launch the mobile uploader in December.",
            valid_timestamps=["00:15", "01:10"],
            summary_preview="Team aligned on December mobile uploader launch.",
            executive_summary=["Mobile uploader launches in December."],
            key_decisions=["Launch mobile uploader in December."],
            action_items=[
                SummaryActionItem(
                    id="a1",
                    task="Complete load testing",
                    owner_name="Marcus Chen",
                    due_date_label="Next Friday",
                    completed=False,
                    source="manual",
                )
            ],
        )
    }

    def fake_get_qa_context(self, user: AuthenticatedUser, meeting_id: UUID) -> MeetingQAContext:
        if meeting_id == MEETING_OTHER_USER:
            raise HTTPException(status_code=403, detail="You do not have permission to access this meeting.")
        if meeting_id == MEETING_NO_TRANSCRIPT:
            raise HTTPException(
                status_code=400,
                detail="Meeting has no transcript yet. Run Whisper transcription before asking AI questions.",
            )
        ctx = contexts.get(meeting_id)
        if not ctx:
            raise HTTPException(status_code=404, detail="Meeting not found.")
        assert ctx.user_id == user.id
        return ctx

    monkeypatch.setattr(SupabaseMeetingService, "get_meeting_qa_context", fake_get_qa_context)

    captured_calls: List[Dict[str, Any]] = []

    def fake_structured_gemini(**kwargs):
        captured_calls.append(kwargs)
        question_section = kwargs["contents"].split("<UNTRUSTED_USER_QUESTION>")[1]
        if "budget" in question_section.lower():
            return GeminiMeetingAnswerOutput(
                answer="This information was not found in the meeting transcript or saved meeting records.",
                answer_found=False,
                referenced_timestamps=["00:15"],  # Must be cleared when answer_found=False
            )
        return GeminiMeetingAnswerOutput(
            answer="The team decided to launch the mobile uploader in December, and Marcus will complete load testing by next Friday.",
            answer_found=True,
            referenced_timestamps=["[00:15]", "01:10", "99:99"],  # 99:99 must be stripped
        )

    monkeypatch.setattr(
        "app.services.gemini_service._invoke_structured_gemini",
        fake_structured_gemini,
    )

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(
        id=USER_A, email="a@example.com", access_token="x.y.z"
    )

    client = TestClient(app)

    # 1. Grounded question filters invalid timestamps and uses untrusted delimiters
    res = client.post(
        f"/api/v1/qa/{MEETING_OWNED}",
        json={
            "question": "When is the mobile uploader launching and who handles load testing?",
            "history": [{"role": "user", "content": "Hi"}, {"role": "assistant", "content": "Ask away."}],
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["answer_found"] is True
    assert body["referenced_timestamps"] == ["00:15", "01:10"]
    assert body["context_truncated"] is False
    assert "test-gemini-secret" not in res.text
    assert "<UNTRUSTED_MEETING_TRANSCRIPT>" in captured_calls[-1]["contents"]
    assert "<UNTRUSTED_USER_QUESTION>" in captured_calls[-1]["contents"]
    assert "UNTRUSTED DATA" in captured_calls[-1]["system_instruction"]

    # 2. Unsupported question forces referenced_timestamps=[]
    res_unfound = client.post(
        f"/api/v1/qa/{MEETING_OWNED}",
        json={"question": "What was the marketing budget?"},
    )
    assert res_unfound.status_code == 200
    body_unfound = res_unfound.json()
    assert body_unfound["answer_found"] is False
    assert body_unfound["referenced_timestamps"] == []
    assert "not found" in body_unfound["answer"].lower()

    # 3. Validation rejects empty/whitespace-only question or oversized history
    assert (
        client.post(f"/api/v1/qa/{MEETING_OWNED}", json={"question": "   \n  "}).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/v1/qa/{MEETING_OWNED}",
            json={
                "question": "Valid?",
                "history": [{"role": "user", "content": f"turn {i}"} for i in range(7)],
            },
        ).status_code
        == 422
    )

    # 4. Ownership isolation and missing-transcript handling
    assert (
        client.post(f"/api/v1/qa/{MEETING_OTHER_USER}", json={"question": "Secret?"}).status_code
        == 403
    )
    assert (
        client.post(f"/api/v1/qa/{MEETING_NO_TRANSCRIPT}", json={"question": "Anything?"}).status_code
        == 400
    )


def test_answer_meeting_question_with_gemini_propagates_truncation_limitation(
    monkeypatch: pytest.MonkeyPatch,
):
    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon",
        gemini_api_key="secret",
        gemini_model="gemini-2.5-flash",
    )
    long_segments = [
        MeetingQATranscriptSegment(
            timestamp_label=f"00:{i:02d}",
            speaker_name="Speaker",
            content="Detailed engineering metrics review and capacity planning notes. " * 4,
        )
        for i in range(15)
    ]

    captured = {}

    def fake_invoke(**kwargs):
        captured["system_instruction"] = kwargs["system_instruction"]
        return GeminiMeetingAnswerOutput(
            answer="This information was not found in the reviewed portion of the transcript.",
            answer_found=False,
            referenced_timestamps=[],
        )

    monkeypatch.setattr("app.services.gemini_service._invoke_structured_gemini", fake_invoke)

    model, out, truncated, note = answer_meeting_question_with_gemini(
        settings=settings,
        meeting_title="Long Call",
        category="Engineering",
        date_label="Nov 28",
        participants=[],
        notes="",
        segments=long_segments,
        transcript_text="",
        valid_timestamps=[s.timestamp_label for s in long_segments],
        summary_preview="",
        executive_summary=[],
        key_decisions=[],
        action_items=[],
        question="Did anyone mention pricing?",
        max_transcript_chars=600,
    )

    assert model == "gemini-2.5-flash"
    assert truncated is True
    assert note is not None and "omitted" in note.lower()
    assert "PARTIAL" in captured["system_instruction"]
    assert out.answer_found is False
