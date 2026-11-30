from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

QARoleLiteral = Literal["user", "assistant"]

MAX_QA_QUESTION_CHARS = 2000
MAX_QA_HISTORY_TURNS = 6


def _clean_untrusted_text(value: str, max_len: int, field_label: str) -> str:
    """Strip unsafe ASCII control characters (preserving tabs/newlines) and validate bounds."""
    cleaned = "".join(
        ch for ch in (value or "") if ch in ("\n", "\t") or ord(ch) >= 32
    ).strip()
    if not cleaned:
        raise ValueError(f"{field_label} must not be empty.")
    if len(cleaned) > max_len:
        raise ValueError(f"{field_label} must be at most {max_len} characters.")
    return cleaned


class QAConversationTurn(BaseModel):
    role: QARoleLiteral
    content: str = Field(
        description="Previous session-scoped Q&A turn text.",
    )

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        return _clean_untrusted_text(value, MAX_QA_QUESTION_CHARS, "Conversation message")


class AskMeetingQuestionRequest(BaseModel):
    question: str = Field(
        description="User question about the specific meeting.",
    )
    history: List[QAConversationTurn] = Field(
        default_factory=list,
        max_length=MAX_QA_HISTORY_TURNS,
        description="Optional recent Q&A turns from the current UI session.",
    )
    model: Optional[str] = Field(
        default=None,
        description="Optional Gemini model override (defaults to GEMINI_MODEL).",
    )

    @field_validator("question")
    @classmethod
    def validate_question(cls, value: str) -> str:
        return _clean_untrusted_text(value, MAX_QA_QUESTION_CHARS, "Question")


class GeminiMeetingAnswerOutput(BaseModel):
    answer: str = Field(
        description="Direct answer grounded strictly in the meeting transcript and saved meeting records.",
    )
    answer_found: bool = Field(
        default=True,
        description="True when the transcript or saved meeting records directly support the answer; false if unsupported or not found.",
    )
    referenced_timestamps: List[str] = Field(
        default_factory=list,
        description="Exact transcript timestamp labels (e.g. '01:24') supporting the answer. Empty list if not found.",
    )


class MeetingQuestionResponse(BaseModel):
    meeting_id: UUID
    user_id: UUID
    question: str
    answer: str
    answer_found: bool
    referenced_timestamps: List[str] = Field(default_factory=list)
    model: str
    context_truncated: bool = False
    context_limitation_note: Optional[str] = None
