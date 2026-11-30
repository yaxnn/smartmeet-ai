import logging
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, status

from app.core.config import Settings, get_settings
from app.core.security import AuthenticatedUser, get_current_user
from app.schemas.summary import GenerateSummaryRequest, SummaryResponse
from app.services.gemini_service import (
    generate_meeting_summary_with_gemini,
    validate_gemini_model_name,
)
from app.services.supabase_service import SupabaseMeetingService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/summaries", tags=["summaries"])


@router.get("/{meeting_id}", response_model=SummaryResponse)
def get_meeting_summary(
    meeting_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> SummaryResponse:
    """Retrieve the persisted summary and action items for an owned meeting."""
    supabase_service = SupabaseMeetingService(settings)
    return supabase_service.get_meeting_summary(user=user, meeting_id=meeting_id)


@router.post("/{meeting_id}", response_model=SummaryResponse)
def generate_meeting_summary(
    meeting_id: UUID,
    payload: Optional[GenerateSummaryRequest] = Body(default=None),
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> SummaryResponse:
    """
    Verify meeting ownership, load persisted transcript text, generate structured
    summary/decisions/action items via Gemini, upsert public.summaries, and replace
    only previous AI-generated action items (preserving all manual action items).
    """
    supabase_service = SupabaseMeetingService(settings)
    context = supabase_service.get_meeting_summary_context(user=user, meeting_id=meeting_id)

    if context.summary_status == "processing":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="AI summary generation is already in progress for this meeting.",
        )

    requested_model = payload.model if payload else None
    model_name = validate_gemini_model_name(
        requested_model or settings.gemini_model or "gemini-2.5-flash"
    )

    if not settings.is_gemini_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GEMINI_API_KEY is not configured on the backend.",
        )

    supabase_service.update_summary_status(
        user=user,
        meeting_id=meeting_id,
        status_value="processing",
        error_message="",
        model=model_name,
    )

    try:
        used_model, summary_output = generate_meeting_summary_with_gemini(
            settings=settings,
            meeting_title=context.title,
            category=context.category,
            participants=context.participants,
            transcript_text=context.transcript_text,
            model_override=requested_model,
        )

        return supabase_service.save_completed_summary(
            user=user,
            meeting_id=meeting_id,
            model=used_model,
            summary_output=summary_output,
        )
    except HTTPException as exc:
        supabase_service.update_summary_status(
            user=user,
            meeting_id=meeting_id,
            status_value="failed",
            error_message=str(exc.detail),
            model=model_name,
        )
        raise
    except Exception as exc:
        logger.exception("Unexpected summary failure for meeting=%s: %s", meeting_id, type(exc).__name__)
        supabase_service.update_summary_status(
            user=user,
            meeting_id=meeting_id,
            status_value="failed",
            error_message="Unexpected error while generating AI summary.",
            model=model_name,
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unexpected error while generating AI summary.",
        ) from exc
