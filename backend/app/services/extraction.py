"""Rate confirmation extraction (FR-2, FR-3), run in the background.

request_extraction marks the document as "processing" in the request's transaction;
run_extraction then reads the file and calls the model after the response is sent,
with its own short database transactions, so no transaction stays open while the
model works. The result (normalized fields and review flags) is stored on the
document, where the New load review screen picks it up. The load itself is only
created when the dispatcher confirms the form (FR-4).
"""

import logging
from datetime import UTC, datetime
from typing import Any

from botocore.client import BaseClient
from fastapi.concurrency import run_in_threadpool
from psycopg import AsyncConnection
from psycopg_pool import AsyncConnectionPool

from app.core.config import Settings
from app.core.errors import BadRequestError, ForbiddenError, ServiceUnavailableError
from app.core.permissions import Permission
from app.extraction.extractors import Carrier, ExtractionError, Extractor
from app.extraction.normalize import normalize
from app.repositories import documents
from app.services import documents as document_service
from app.services.auth import CurrentUser

logger = logging.getLogger(__name__)

Row = dict[str, Any]

STALE_MESSAGE = "Reading took too long. Try again."
NOT_A_RATE_CONFIRMATION = (
    "This doesn't look like a rate confirmation. Check the file, or enter the load manually."
)
UNEXPECTED_ERROR = "Something went wrong while reading the rate confirmation. Try again."


def can_see_results(actor: CurrentUser) -> bool:
    """Extraction results include the rate, so they follow the rate's visibility."""
    return Permission.LOADS_VIEW_ALL in actor.permissions


def extraction_view(row: Row) -> dict[str, Any]:
    """The extraction state of a document as shown to clients."""
    status = {"uploaded": "not_started"}.get(row["status"], row["status"])
    error = row["processing_error"]
    if row["extraction_stale"]:
        status, error = "failed", STALE_MESSAGE
    result = row["extracted_fields"] if status == "processed" else None
    return {
        "status": status,
        "error": error if status == "failed" else None,
        "fields": result["fields"] if result else None,
        "flags": result["flags"] if result else None,
    }


async def request_extraction(
    conn: AsyncConnection, actor: CurrentUser, document_id: int, extractor: Extractor | None
) -> bool:
    """Start reading a rate confirmation. False if a read is already in progress."""
    for permission in (Permission.LOADS_CREATE, Permission.DOCUMENTS_UPLOAD):
        if permission not in actor.permissions:
            raise ForbiddenError("You do not have permission to perform this action.")
    document = await document_service.get_document(conn, actor, document_id)
    if document["doc_type"] != "rate_confirmation":
        raise BadRequestError(
            "Only rate confirmations can be read automatically.",
            code="extraction_not_supported",
        )
    if extractor is None:
        raise ServiceUnavailableError(
            "Automatic reading isn't set up. Enter the load manually.",
            code="extraction_unavailable",
        )
    return await documents.begin_extraction(conn, actor.organization_id, document_id)


async def run_extraction(
    pool: AsyncConnectionPool,
    s3: BaseClient,
    settings: Settings,
    extractor: Extractor,
    document_id: int,
) -> None:
    """Background job: read the file, call the model, and store the result or error."""
    try:
        async with pool.connection() as conn:
            source = await documents.get_for_extraction(conn, document_id)
        content = await run_in_threadpool(
            document_service.read_object,
            s3,
            settings.s3_bucket,
            source["storage_key"],
            document_service.MAX_FILE_BYTES,
        )
        if content is None:
            raise ExtractionError("The file is missing from storage. Upload it again.")
        result = await extractor.extract(
            content,
            source["mime_type"],
            source["original_filename"],
            Carrier(source["carrier_name"], source["carrier_mc"], source["carrier_usdot"]),
        )
        if not result.is_rate_confirmation:
            raise ExtractionError(NOT_A_RATE_CONFIRMATION)
        stored = {
            **normalize(result),
            "model": extractor.model,
            "extracted_at": datetime.now(UTC).isoformat(),
        }
        async with pool.connection() as conn:
            await documents.finish_extraction(conn, document_id, stored)
    except ExtractionError as exc:
        await _fail(pool, document_id, exc.message)
    except Exception:
        logger.exception("Extraction of document %s failed", document_id)
        await _fail(pool, document_id, UNEXPECTED_ERROR)


async def _fail(pool: AsyncConnectionPool, document_id: int, message: str) -> None:
    try:
        async with pool.connection() as conn:
            await documents.fail_extraction(conn, document_id, message)
    except Exception:
        # The read will show as stale after a few minutes and can be retried.
        logger.exception("Could not record the extraction failure of document %s", document_id)
