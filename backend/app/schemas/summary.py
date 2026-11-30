from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field

SummaryStatusLiteral = Literal["pending", "processing", "completed", "failed"]
ActionItemSourceLiteral = Literal["manual", "ai"]


class GeminiStatus(BaseModel):
    configured: bool
    model: str


class GeminiActionItemOutput(BaseModel):
    task: str = Field(
        description="Concrete, actionable next step extracted from the meeting transcript."
    )
    owner_name: str = Field(
        default="Unassigned",
        description="Person or team responsible if mentioned in the transcript, otherwise 'Unassigned'.",
    )
    due_date_label: str = Field(
        default="TBD",
        description="Target due date or timeframe if mentioned, otherwise 'TBD'.",
    )


class GeminiMeetingSummaryOutput(BaseModel):
    preview_text: str = Field(
        description="A concise 1-2 sentence overview of the meeting outcome."
    )
    executive_summary: List[str] = Field(
        description="2 to 5 concise paragraphs or bullet-style takeaways summarizing the meeting."
    )
    key_decisions: List[str] = Field(
        default_factory=list,
        description="Confirmed decisions made during the meeting. Empty list if none were confirmed.",
    )
    action_items: List[GeminiActionItemOutput] = Field(
        default_factory=list,
        description="Follow-up action items explicitly assigned or agreed upon in the transcript.",
    )


class GenerateSummaryRequest(BaseModel):
    model: Optional[str] = Field(
        default=None,
        description="Optional Gemini model override (defaults to GEMINI_MODEL).",
    )


class SummaryActionItem(BaseModel):
    id: Optional[str] = None
    task: str
    owner_name: str
    due_date_label: str
    completed: bool = False
    source: ActionItemSourceLiteral = "ai"


class SummaryResponse(BaseModel):
    meeting_id: UUID
    user_id: UUID
    status: SummaryStatusLiteral
    model: str = ""
    preview_text: str = ""
    executive_summary: List[str] = Field(default_factory=list)
    key_decisions: List[str] = Field(default_factory=list)
    action_items: List[SummaryActionItem] = Field(default_factory=list)
    error_message: Optional[str] = None
    summarized_at: Optional[str] = None
