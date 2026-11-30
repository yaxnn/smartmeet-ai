import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes_health import router as health_router
from app.api.routes_media import router as media_router
from app.api.routes_qa import router as qa_router
from app.api.routes_summaries import router as summaries_router
from app.api.routes_transcriptions import router as transcriptions_router
from app.core.config import get_settings
from app.core.logging import configure_logging

settings = get_settings()
configure_logging("INFO")
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logger.info(
        "Starting %s v%s (supabase_configured=%s, bucket=%s, transcription_mode=%s, whisper_model=%s)",
        settings.app_name,
        settings.app_version,
        settings.is_supabase_configured,
        settings.supabase_media_bucket,
        settings.normalized_transcription_mode,
        settings.whisper_model,
    )
    yield
    logger.info("Shutting down %s", settings.app_name)


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(health_router)
app.include_router(media_router)
app.include_router(transcriptions_router)
app.include_router(summaries_router)
app.include_router(qa_router)
