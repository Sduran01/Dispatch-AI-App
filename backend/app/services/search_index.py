"""Indexing documents for search (FR-5), run in the background after each upload.

The document's text is read from its PDF text layer (pypdf), or, for scans and
photos, transcribed by the model (when configured). A PDF counts as a scan when its
pages average under MIN_CHARS_PER_PAGE characters or pypdf can't open it; it is
judged as a whole, so the scanned pages of a mixed packet are not transcribed.

The text is split into passages (search/text.py) that are stored with a keyword
index and, when an embedding provider is configured, an embedding for search by
meaning. Without a provider, passages are stored without embeddings and
fill_missing_embeddings adds them later. The full text is also kept in
documents.extracted_text (for the assistant); search reads only the passages.

The model calls run outside any database transaction. A document left 'pending'
(for example by a restart mid-index) or 'failed' is retried by
`uv run python -m scripts.index_documents`.
"""

import logging

from botocore.client import BaseClient
from fastapi.concurrency import run_in_threadpool
from psycopg_pool import AsyncConnectionPool

from app.core.config import Settings
from app.repositories import search
from app.search.providers import Embedder, SearchAI, Transcriber
from app.search.text import chunk_pages, clean, looks_scanned, pdf_pages
from app.services.documents import MAX_FILE_BYTES, read_object

logger = logging.getLogger(__name__)


async def _pages(
    content: bytes, mime_type: str, filename: str, transcriber: Transcriber | None
) -> list[str]:
    pages = None
    if mime_type == "application/pdf":
        pages = await run_in_threadpool(pdf_pages, content)
        if pages is not None and not looks_scanned(pages):
            return pages
    if transcriber is None:
        # A scan without a transcriber: searchable by title, type, and links only.
        return pages or []
    return [clean(page) for page in await transcriber.transcribe(content, mime_type, filename)]


async def _embed(embedder: Embedder | None, texts: list[str]) -> list[list[float]] | None:
    if embedder is None or not texts:
        return None
    try:
        return await embedder.embed(texts)
    except Exception:
        # Keyword search still works; fill_missing_embeddings retries later.
        logger.exception("Embedding passages failed; stored them for keyword search only")
        return None


async def index_document(
    pool: AsyncConnectionPool,
    s3: BaseClient,
    settings: Settings,
    ai: SearchAI,
    document_id: int,
) -> None:
    """Background job: read the document's text, split it, embed it, and store it."""
    try:
        async with pool.connection() as conn:
            source = await search.get_for_indexing(conn, document_id)
        if source is None:  # Deleted in the meantime.
            return
        content = await run_in_threadpool(
            read_object, s3, settings.s3_bucket, source["storage_key"], MAX_FILE_BYTES
        )
        if content is None:
            raise FileNotFoundError(source["storage_key"])
        pages = await _pages(
            content, source["mime_type"], source["original_filename"], ai.transcriber
        )
        chunks = chunk_pages(pages)
        embeddings = await _embed(ai.embedder, [text for _, text in chunks])
        async with pool.connection() as conn:
            await search.save_index(
                conn,
                document_id,
                text="\n\n".join(page for page in pages if page),
                page_count=len(pages),
                chunks=chunks,
                embeddings=embeddings,
                embedding_model=ai.embedder.model if embeddings and ai.embedder else None,
            )
    except Exception:
        logger.exception("Indexing document %s for search failed", document_id)
        try:
            async with pool.connection() as conn:
                await search.mark_index_failed(conn, document_id)
        except Exception:
            logger.exception("Could not record the indexing failure of document %s", document_id)


async def fill_missing_embeddings(
    pool: AsyncConnectionPool, embedder: Embedder, batch: int = 64
) -> int:
    """Embed passages stored without an embedding. Returns how many were embedded."""
    done = 0
    while True:
        async with pool.connection() as conn:
            rows = await search.chunks_without_embeddings(conn, batch)
        if not rows:
            return done
        vectors = await embedder.embed([row["content"] for row in rows])
        async with pool.connection() as conn:
            await search.set_embeddings(
                conn,
                [
                    (row["document_id"], row["chunk_index"], vector)
                    for row, vector in zip(rows, vectors, strict=True)
                ],
                embedder.model,
            )
        done += len(rows)
