"""Hybrid search across loads, drivers, trucks, and documents (FR-5).

Records match by keyword. Documents match by title, by the words in their text
(full-text search), and by meaning (embeddings); the three rankings are merged with
reciprocal rank fusion, so a document found several ways ranks higher.

Every query runs within the caller's data scope before ranking (requirements §6):
drivers only find their own loads and documents, and drivers and trucks are only
searched with the permission to manage them.
"""

import asyncio
import logging
import re
from collections import OrderedDict, defaultdict
from typing import Any

from psycopg import AsyncConnection

from app.core.config import Settings
from app.core.permissions import Permission
from app.repositories import search
from app.search.providers import Embedder
from app.services.auth import CurrentUser
from app.services.documents import scope_user, with_links
from app.services.loads import driver_scope, sees_all

logger = logging.getLogger(__name__)

Row = dict[str, Any]

MAX_QUERY_CHARS = 200
MAX_WORDS = 8
# Reciprocal rank fusion constant (the usual value): score = sum of 1 / (K + rank).
RRF_K = 60
EXCERPT_CHARS = 220
QUERY_EMBEDDING_TIMEOUT = 5.0

_HIGHLIGHT = re.compile(f"({search.MATCH_START}[^{search.MATCH_END}]*{search.MATCH_END})")


class _QueryCache:
    """Recent query embeddings, so typing and retyping a query doesn't call the model
    again for each repeat."""

    def __init__(self, size: int = 256) -> None:
        self._items: OrderedDict[tuple[str, str], list[float]] = OrderedDict()
        self._size = size

    def get(self, key: tuple[str, str]) -> list[float] | None:
        vector = self._items.get(key)
        if vector is not None:
            self._items.move_to_end(key)
        return vector

    def put(self, key: tuple[str, str], vector: list[float]) -> None:
        self._items[key] = vector
        self._items.move_to_end(key)
        while len(self._items) > self._size:
            self._items.popitem(last=False)


_query_cache = _QueryCache()


async def _embed_query(embedder: Embedder | None, query: str) -> list[float] | None:
    """The query's embedding, or None to search by keyword only."""
    if embedder is None:
        return None
    key = (embedder.model, query.lower())
    cached = _query_cache.get(key)
    if cached is not None:
        return cached
    try:
        (vector,) = await asyncio.wait_for(embedder.embed([query]), QUERY_EMBEDDING_TIMEOUT)
    except Exception:
        logger.warning("Query embedding failed; searching by keyword only", exc_info=True)
        return None
    _query_cache.put(key, vector)
    return vector


def highlight(headline: str) -> list[dict[str, Any]]:
    """Split a ts_headline result into plain and matched segments."""
    parts = []
    for part in _HIGHLIGHT.split(headline):
        if part.startswith(search.MATCH_START):
            parts.append({"text": part[1:-1], "match": True})
        elif part:
            parts.append({"text": part, "match": False})
    return parts


def excerpt(content: str) -> list[dict[str, Any]]:
    text = " ".join(content.split())
    if len(text) > EXCERPT_CHARS:
        cut = text.rfind(" ", 0, EXCERPT_CHARS)
        text = text[: cut if cut > 0 else EXCERPT_CHARS] + " …"
    return [{"text": text, "match": False}]


def _group(rows: list[Row], limit: int) -> dict[str, Any]:
    return {"items": rows[:limit], "has_more": len(rows) > limit}


async def _documents(
    conn: AsyncConnection,
    actor: CurrentUser,
    settings: Settings,
    *,
    query: str,
    words: list[str],
    vector: list[float] | None,
    model: str | None,
    limit: int,
) -> dict[str, Any]:
    org, scope = actor.organization_id, scope_user(actor)
    scores: defaultdict[int, float] = defaultdict(float)
    matched: defaultdict[int, list[str]] = defaultdict(list)
    passages: dict[int, Row] = {}

    def add(rank: int, document_id: int, how: str) -> None:
        scores[document_id] += 1 / (RRF_K + rank + 1)
        matched[document_id].append(how)

    for rank, document_id in enumerate(
        await search.documents_by_title(conn, org, scope_user=scope, words=words)
    ):
        add(rank, document_id, "title")

    for rank, row in enumerate(
        await search.passages_by_keyword(conn, org, scope_user=scope, query=query)
    ):
        add(rank, row["document_id"], "text")
        passages[row["document_id"]] = {
            "page_number": row["page_number"],
            "snippet": highlight(row["headline"]),
        }

    if vector is not None and model is not None:
        rows = await search.passages_by_meaning(
            conn, org, scope_user=scope, vector=vector, model=model
        )
        rank = 0
        for row in rows:
            document_id = row["document_id"]
            if row["similarity"] < settings.search_min_similarity or "meaning" in matched.get(
                document_id, []
            ):
                continue  # Not similar enough, or a better passage of it was counted.
            add(rank, document_id, "meaning")
            rank += 1
            passages.setdefault(
                document_id,
                {"page_number": row["page_number"], "snippet": excerpt(row["content"])},
            )

    ranked = sorted(scores, key=lambda document_id: (-scores[document_id], -document_id))
    top = ranked[: limit + 1]
    if not top:
        return _group([], limit)
    rows = {row["id"]: row for row in await search.documents_by_id(conn, org, top, scope)}
    documents = await with_links(conn, actor, [rows[i] for i in top if i in rows])
    return _group(
        [
            {
                **document,
                "matched": matched[document["id"]],
                **passages.get(document["id"], {"page_number": None, "snippet": []}),
            }
            for document in documents
        ],
        limit,
    )


async def search_all(
    conn: AsyncConnection,
    actor: CurrentUser,
    settings: Settings,
    embedder: Embedder | None,
    raw_query: str,
    limit: int,
) -> dict[str, Any]:
    query = " ".join(raw_query.split())[:MAX_QUERY_CHARS]
    words = query.split()[:MAX_WORDS]
    empty = _group([], limit)
    if not words:
        return {
            "query": query,
            "semantic": False,
            "loads": empty,
            "drivers": empty,
            "trucks": empty,
            "documents": empty,
        }

    vector = await _embed_query(embedder, query)
    org = actor.organization_id
    loads = await search.search_loads(
        conn,
        org,
        driver_user=driver_scope(actor),
        internal=sees_all(actor),
        query=query,
        words=words,
        limit=limit + 1,
    )
    drivers = (
        await search.search_drivers(conn, org, query=query, words=words, limit=limit + 1)
        if Permission.DRIVERS_MANAGE in actor.permissions
        else []
    )
    trucks = (
        await search.search_trucks(conn, org, query=query, words=words, limit=limit + 1)
        if Permission.TRUCKS_MANAGE in actor.permissions
        else []
    )
    documents = await _documents(
        conn,
        actor,
        settings,
        query=query,
        words=words,
        vector=vector,
        model=embedder.model if embedder else None,
        limit=limit,
    )
    return {
        "query": query,
        "semantic": vector is not None,
        "loads": _group(loads, limit),
        "drivers": _group(drivers, limit),
        "trucks": _group(trucks, limit),
        "documents": documents,
    }
