import logging
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.config import Settings, get_settings
from app.core.security import AuthenticatedUser, get_current_user
from app.schemas.qa import AskMeetingQuestionRequest, MeetingQuestionResponse
from app.services.gemini_service import (
    answer_meeting_question_with_gemini,
    validate_gemini_model_name,
)
from app.services.supabase_service import SupabaseMeetingService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/qa", tags=["qa"])


@router.post("/{meeting_id}", response_model=MeetingQuestionResponse)
def ask_meeting_question(
    meeting_id: UUID,
    payload: AskMeetingQuestionRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> MeetingQuestionResponse:
    """
    Verify meeting ownership, load transcript segments and saved meeting records,
    and return a strictly grounded Gemini answer with verified transcript timestamp citations.
    """
    validate_gemini_model_name(
        payload.model or settings.gemini_model or "gemini-2.5-flash"
    )

    if not settings.is_gemini_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GEMINI_API_KEY is not configured on the backend.",
        )

    supabase_service = SupabaseMeetingService(settings)
    context = supabase_service.get_meeting_qa_context(user=user, meeting_id=meeting_id)

    try:
        used_model, qa_output, context_truncated, limitation_note = (
            answer_meeting_question_with_gemini(
                settings=settings,
                meeting_title=context.title,
                category=context.category,
                date_label=context.date_label,
                participants=context.participants,
                notes=context.notes,
                segments=context.segments,
                transcript_text=context.transcript_text,
                valid_timestamps=context.valid_timestamps,
                summary_preview=context.summary_preview,
                executive_summary=context.executive_summary,
                key_decisions=context.key_decisions,
                action_items=context.action_items,
                question=payload.question,
                history=payload.history,
                model_override=payload.model,
            )
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Unexpected QA failure for meeting=%s: %s", meeting_id, type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unexpected error while answering meeting question.",
        ) from exc

    return MeetingQuestionResponse(
        meeting_id=meeting_id,
        user_id=user.id,
        question=payload.question,
        answer=qa_output.answer,
        answer_found=qa_output.answer_found,
        referenced_timestamps=qa_output.referenced_timestamps,
        model=used_model,
        context_truncated=context_truncated,
        context_limitation_note=limitation_note,
    )
