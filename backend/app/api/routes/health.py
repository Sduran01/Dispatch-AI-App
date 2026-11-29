"""Liveness and readiness probes (used by Docker and AWS load balancers)."""

import logging

from fastapi import APIRouter, Response, status
from fastapi.concurrency import run_in_threadpool

from app.api.deps import DbConn, S3Dep, SettingsDep
from app.schemas.health import HealthResponse, ReadinessResponse

logger = logging.getLogger(__name__)

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    """The process is up. Does not check dependencies."""
    return HealthResponse(status="ok")


@router.get("/health/ready", response_model=ReadinessResponse)
async def ready(
    response: Response, conn: DbConn, s3: S3Dep, settings: SettingsDep
) -> ReadinessResponse:
    """The API can reach PostgreSQL and the documents bucket."""
    database = "ok"
    try:
        await conn.execute("SELECT 1")
    except Exception:
        logger.exception("Readiness check: database unavailable")
        database = "unavailable"

    storage = "ok"
    try:
        await run_in_threadpool(s3.head_bucket, Bucket=settings.s3_bucket)
    except Exception:
        logger.exception("Readiness check: storage unavailable")
        storage = "unavailable"

    overall = "ok" if database == storage == "ok" else "unavailable"
    if overall != "ok":
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return ReadinessResponse(status=overall, database=database, storage=storage)
