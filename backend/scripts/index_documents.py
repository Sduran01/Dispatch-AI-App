"""Index documents for search that aren't yet: documents uploaded before search
existed, ones left pending by a restart, and (with --retry-failed) ones that failed.
Then embed passages stored without embeddings, for example after OPENAI_API_KEY was
added. Safe to run again at any time.

    uv run python -m scripts.index_documents [--retry-failed]
"""

import argparse
import asyncio
import logging

from app.core.config import get_settings
from app.core.db import create_pool
from app.core.storage import create_s3_client
from app.repositories import search
from app.search.providers import get_search_ai
from app.services.search_index import fill_missing_embeddings, index_document


async def run(retry_failed: bool) -> None:
    settings = get_settings()
    ai = get_search_ai(settings)
    s3 = create_s3_client(settings)
    pool = create_pool(settings)
    await pool.open()
    try:
        async with pool.connection() as conn:
            ids = await search.documents_to_index(conn, include_failed=retry_failed)
        print(f"Indexing {len(ids)} document(s)…")
        for number, document_id in enumerate(ids, start=1):
            await index_document(pool, s3, settings, ai, document_id)
            print(f"  {number}/{len(ids)} document {document_id}")
        async with pool.connection() as conn:
            failed = await search.documents_to_index(conn, include_failed=True)
            pending = set(await search.documents_to_index(conn, include_failed=False))
        failed = [i for i in failed if i not in pending]
        if failed:
            print(f"{len(failed)} document(s) failed; see the log. Retry with --retry-failed.")
        if ai.embedder is None:
            print("No embedding provider (OPENAI_API_KEY): search stays keyword-only.")
        else:
            print(f"Embedded {await fill_missing_embeddings(pool, ai.embedder)} passage(s).")
    finally:
        await pool.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--retry-failed", action="store_true", help="Also retry failed documents")
    args = parser.parse_args()
    logging.basicConfig(level=logging.WARNING)
    asyncio.run(run(args.retry_failed))


if __name__ == "__main__":
    main()
