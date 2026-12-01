"""FastAPI application entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.csrf import OriginCheckMiddleware
from app.api.router import api_router, root_router
from app.core.config import get_settings
from app.core.db import create_pool
from app.core.errors import register_exception_handlers
from app.core.storage import create_s3_client
from app.extraction.extractors import get_extractor
from app.search.providers import get_search_ai


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    pool = create_pool(settings)
    await pool.open()
    app.state.db_pool = pool
    app.state.s3 = create_s3_client(settings)
    app.state.extractor = get_extractor(settings)  # None when extraction is off.
    app.state.search_ai = get_search_ai(settings)  # Keyword-only without a provider.
    try:
        yield
    finally:
        await pool.close()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Dispatch Assistant API",
        lifespan=lifespan,
        # Interactive docs only outside production.
        docs_url=None if settings.app_env == "production" else "/docs",
        redoc_url=None,
        openapi_url=None if settings.app_env == "production" else "/openapi.json",
    )
    register_exception_handlers(app)
    # Added first so it runs after CORS (Starlette runs the last-added middleware first),
    # which lets CORS preflight requests through untouched.
    app.add_middleware(OriginCheckMiddleware, allowed_origins=settings.cors_origins)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,  # Required for httpOnly auth cookies.
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(root_router)
    app.include_router(api_router)
    return app


app = create_app()
