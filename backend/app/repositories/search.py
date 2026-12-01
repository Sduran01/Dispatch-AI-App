"""SQL for hybrid search: indexing document passages, and matching records and
passages within the caller's data scope.

Records (loads, drivers, trucks) match by keyword: every word of the query must
appear somewhere in the record (case-insensitive, partial words allowed). Document
passages match by full-text search (document_chunks.tsv) and by meaning
(document_chunks.embedding); the service merges the rankings.
"""

import re
from typing import Any

from psycopg import AsyncConnection
from psycopg.types.json import Jsonb

from app.repositories.documents import COLUMNS as DOCUMENT_COLUMNS
from app.repositories.documents import VISIBLE as DOCUMENT_VISIBLE

Row = dict[str, Any]

# Rows considered from each ranking before merging.
CANDIDATES = 50

# Words a document type is found by, besides its code.
DOC_TYPE_WORDS = {
    "rate_confirmation": "rate confirmation ratecon",
    "bol": "bol bill of lading",
    "pod": "pod proof of delivery",
    "invoice": "invoice",
    "lumper_receipt": "lumper receipt",
    "w9": "w9 w-9",
    "insurance": "insurance certificate coi",
    "registration": "registration",
    "cdl": "cdl license",
    "other": "other",
}

# ts_headline marks matches with these control characters (removed from passages when
# they are stored), and the service turns them into highlighted segments.
MATCH_START, MATCH_END = "\x01", "\x02"
_HEADLINE_OPTIONS = (
    f"StartSel={MATCH_START}, StopSel={MATCH_END}, "
    'MaxWords=30, MinWords=12, MaxFragments=2, FragmentDelimiter=" … "'
)

# Every pattern (one per query word, see like_patterns) must match the haystack.
_ALL_WORDS = "NOT EXISTS (SELECT 1 FROM unnest(%(patterns)s::text[]) p WHERE {} NOT ILIKE p)"


def like_patterns(words: list[str]) -> list[str]:
    """ILIKE patterns matching each word anywhere, with wildcards in it taken literally."""
    escaped = (w.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") for w in words)
    return [f"%{word}%" for word in escaped]


def vector_literal(vector: list[float]) -> str:
    return "[" + ",".join(repr(value) for value in vector) + "]"


# --- Indexing --------------------------------------------------------------------------


async def get_for_indexing(conn: AsyncConnection, document_id: int) -> Row | None:
    cur = await conn.execute(
        """
        SELECT id, organization_id, storage_key, mime_type, original_filename
        FROM documents WHERE id = %s AND deleted_at IS NULL
        """,
        (document_id,),
    )
    return await cur.fetchone()


async def documents_to_index(conn: AsyncConnection, *, include_failed: bool) -> list[int]:
    cur = await conn.execute(
        """
        SELECT id FROM documents
        WHERE deleted_at IS NULL
          AND (index_status = 'pending' OR (%s AND index_status = 'failed'))
        ORDER BY id
        """,
        (include_failed,),
    )
    return [row["id"] for row in await cur.fetchall()]


async def save_index(
    conn: AsyncConnection,
    document_id: int,
    *,
    text: str,
    page_count: int,
    chunks: list[tuple[int, str]],
    embeddings: list[list[float]] | None,
    embedding_model: str | None,
) -> None:
    """Replace the document's passages and mark it indexed. Call inside a transaction."""
    cur = await conn.execute(
        "SELECT organization_id FROM documents WHERE id = %s FOR UPDATE", (document_id,)
    )
    row = await cur.fetchone()
    if row is None:
        return
    await conn.execute("DELETE FROM document_chunks WHERE document_id = %s", (document_id,))
    async with conn.cursor() as cursor:
        await cursor.executemany(
            """
            INSERT INTO document_chunks (document_id, chunk_index, organization_id, page_number,
                                         content, embedding, embedding_model)
            VALUES (%s, %s, %s, %s, %s, %s::vector, %s)
            """,
            [
                (
                    document_id,
                    index,
                    row["organization_id"],
                    page,
                    content,
                    vector_literal(embeddings[index]) if embeddings else None,
                    embedding_model if embeddings else None,
                )
                for index, (page, content) in enumerate(chunks)
            ],
        )
    await conn.execute(
        """
        UPDATE documents
        SET extracted_text = %s, page_count = %s, index_status = 'indexed'
        WHERE id = %s
        """,
        (text or None, page_count, document_id),
    )


async def mark_index_failed(conn: AsyncConnection, document_id: int) -> None:
    await conn.execute("UPDATE documents SET index_status = 'failed' WHERE id = %s", (document_id,))


async def chunks_without_embeddings(conn: AsyncConnection, limit: int) -> list[Row]:
    cur = await conn.execute(
        """
        SELECT c.document_id, c.chunk_index, c.content
        FROM document_chunks c
        JOIN documents d ON d.organization_id = c.organization_id AND d.id = c.document_id
        WHERE c.embedding IS NULL AND d.deleted_at IS NULL
        ORDER BY c.document_id, c.chunk_index
        LIMIT %s
        """,
        (limit,),
    )
    return await cur.fetchall()


async def set_embeddings(
    conn: AsyncConnection, rows: list[tuple[int, int, list[float]]], model: str
) -> None:
    async with conn.cursor() as cursor:
        await cursor.executemany(
            """
            UPDATE document_chunks SET embedding = %s::vector, embedding_model = %s
            WHERE document_id = %s AND chunk_index = %s
            """,
            [(vector_literal(vector), model, doc, index) for doc, index, vector in rows],
        )


# --- Records -----------------------------------------------------------------------------


async def search_loads(
    conn: AsyncConnection,
    organization_id: int,
    *,
    driver_user: int | None,
    internal: bool,
    query: str,
    words: list[str],
    limit: int,
) -> list[Row]:
    """Loads with every word in the load number, broker, commodity, notes, stops,
    driver, or truck. Exact load numbers first, then ones ending with the query
    ("L-4821" for 4821), then ones starting with it, then the most recently updated.
    Internal notes are searched only when `internal` (dispatchers), never for drivers."""
    haystack = """concat_ws(' ', l.load_number, b.name, b.mc_number, b.dot_number,
        l.broker_contact_name, l.commodity, CASE WHEN %(internal)s THEN l.notes END,
        l.driver_instructions, l.driver_notes, replace(l.equipment_type, '_', ' '),
        replace(l.status, '_', ' '), d.full_name, t.unit_number,
        (SELECT string_agg(concat_ws(' ', s.facility_name, s.address, s.city, s.state,
                                     s.zip, s.reference), ' ')
         FROM load_stops s WHERE s.load_id = l.id))"""
    cur = await conn.execute(
        f"""
        SELECT l.id, l.load_number, l.status, l.updated_at, b.name AS broker_name,
               d.full_name AS driver_name, t.unit_number AS truck_unit_number,
               fp.city AS origin_city, fp.state AS origin_state, fp.window_start AS pickup_at,
               ld.city AS destination_city, ld.state AS destination_state
        FROM loads l
        LEFT JOIN brokers b ON b.id = l.broker_id
        LEFT JOIN drivers d ON d.organization_id = l.organization_id AND d.id = l.driver_id
        LEFT JOIN trucks t ON t.organization_id = l.organization_id AND t.id = l.truck_id
        LEFT JOIN LATERAL (SELECT city, state, window_start FROM load_stops s
                           WHERE s.load_id = l.id ORDER BY stop_order LIMIT 1) fp ON true
        LEFT JOIN LATERAL (SELECT city, state FROM load_stops s
                           WHERE s.load_id = l.id ORDER BY stop_order DESC LIMIT 1) ld ON true
        WHERE l.organization_id = %(org)s
          AND (%(driver_user)s::bigint IS NULL OR d.user_id = %(driver_user)s)
          AND {_ALL_WORDS.format(haystack)}
        ORDER BY lower(l.load_number) = lower(%(query)s) DESC,
                 l.load_number ILIKE %(suffix)s DESC,
                 l.load_number ILIKE %(prefix)s DESC,
                 l.updated_at DESC, l.id DESC
        LIMIT %(limit)s
        """,  # noqa: S608 - fixed SQL fragments; values are parameters
        {
            "org": organization_id,
            "driver_user": driver_user,
            "internal": internal,
            "patterns": like_patterns(words),
            "query": query,
            "prefix": like_patterns([query])[0][1:],
            "suffix": like_patterns([query])[0][:-1],
            "limit": limit,
        },
    )
    return await cur.fetchall()


async def search_drivers(
    conn: AsyncConnection, organization_id: int, *, query: str, words: list[str], limit: int
) -> list[Row]:
    """Drivers by name, phone (with or without punctuation), CDL number, or truck."""
    haystack = """concat_ws(' ', d.full_name, d.phone, regexp_replace(d.phone, '\\D', '', 'g'),
        d.cdl_number, t.unit_number)"""
    cur = await conn.execute(
        f"""
        SELECT d.id, d.full_name, d.phone, d.is_active, t.unit_number AS truck_unit_number
        FROM drivers d
        LEFT JOIN trucks t ON t.organization_id = d.organization_id AND t.id = d.current_truck_id
        WHERE d.organization_id = %(org)s AND {_ALL_WORDS.format(haystack)}
        ORDER BY d.is_active DESC, d.full_name ILIKE %(prefix)s DESC, d.full_name, d.id
        LIMIT %(limit)s
        """,  # noqa: S608 - fixed SQL fragments; values are parameters
        {
            "org": organization_id,
            "patterns": like_patterns(words),
            "prefix": like_patterns([query])[0][1:],
            "limit": limit,
        },
    )
    return await cur.fetchall()


async def search_trucks(
    conn: AsyncConnection, organization_id: int, *, query: str, words: list[str], limit: int
) -> list[Row]:
    """Trucks by unit number, VIN, plate, equipment type, or the drivers using them."""
    cur = await conn.execute(
        f"""
        SELECT t.id, t.unit_number, t.equipment_type, t.plate, t.is_active, dr.names AS driver_names
        FROM trucks t
        CROSS JOIN LATERAL (
            SELECT string_agg(d.full_name, ', ' ORDER BY d.full_name) AS names
            FROM drivers d
            WHERE d.organization_id = t.organization_id AND d.current_truck_id = t.id
              AND d.is_active
        ) dr
        WHERE t.organization_id = %(org)s
          AND {
            _ALL_WORDS.format(
                "concat_ws(' ', t.unit_number, t.vin, t.plate, "
                "replace(t.equipment_type, '_', ' '), dr.names)"
            )
        }
        ORDER BY t.is_active DESC, lower(t.unit_number) = lower(%(query)s) DESC,
                 t.unit_number ILIKE %(suffix)s DESC, t.unit_number ILIKE %(prefix)s DESC,
                 t.unit_number, t.id
        LIMIT %(limit)s
        """,  # noqa: S608 - fixed SQL fragments; values are parameters
        {
            "org": organization_id,
            "patterns": like_patterns(words),
            "query": query,
            "prefix": like_patterns([query])[0][1:],
            "suffix": like_patterns([query])[0][:-1],
            "limit": limit,
        },
    )
    return await cur.fetchall()


# --- Documents ---------------------------------------------------------------------------


async def documents_by_title(
    conn: AsyncConnection, organization_id: int, *, scope_user: int | None, words: list[str]
) -> list[int]:
    """Visible documents with every word in the title, file name, or type."""
    cur = await conn.execute(
        f"""
        SELECT d.id
        FROM documents d
        WHERE {DOCUMENT_VISIBLE}
          AND {
            _ALL_WORDS.format(
                "concat_ws(' ', d.title, d.original_filename, %(type_words)s ->> d.doc_type)"
            )
        }
        ORDER BY d.created_at DESC, d.id DESC
        LIMIT {CANDIDATES}
        """,  # noqa: S608 - fixed SQL fragments; values are parameters
        {
            "org": organization_id,
            "scope_user": scope_user,
            "patterns": like_patterns(words),
            "type_words": Jsonb(DOC_TYPE_WORDS),
        },
    )
    return [row["id"] for row in await cur.fetchall()]


async def passages_by_keyword(
    conn: AsyncConnection, organization_id: int, *, scope_user: int | None, query: str
) -> list[Row]:
    """The best full-text match in each visible document, best first, with a headline.

    A passage matches when every word is in it or in its document's title and type
    ("received fresno" finds the passage "Received in good condition" of "POD Fresno").
    The GIN index first narrows to passages with at least one of the words."""
    any_word = " or ".join(re.findall(r"\w+", query))
    if not any_word:
        return []
    labels = """to_tsvector('english', concat_ws(' ', regexp_replace(d.title, '[._-]+', ' ', 'g'),
                                                  %(type_words)s ->> d.doc_type))"""
    cur = await conn.execute(
        f"""
        WITH best AS (
            SELECT DISTINCT ON (c.document_id) c.document_id, c.chunk_index,
                   ts_rank_cd(c.tsv || {labels}, q) AS rank
            FROM document_chunks c
            JOIN documents d ON d.organization_id = c.organization_id AND d.id = c.document_id
            CROSS JOIN websearch_to_tsquery('english', %(query)s) q
            CROSS JOIN websearch_to_tsquery('english', %(any_word)s) q_any
            WHERE c.organization_id = %(org)s AND c.tsv @@ q_any
              AND (c.tsv || {labels}) @@ q AND {DOCUMENT_VISIBLE}
            ORDER BY c.document_id, rank DESC, c.chunk_index
        ), top AS (
            SELECT * FROM best ORDER BY rank DESC, document_id DESC LIMIT {CANDIDATES}
        )
        SELECT top.document_id, top.chunk_index, top.rank, c.page_number,
               -- Highlight each query word found in the passage (some may be in the title).
               ts_headline('english', c.content, websearch_to_tsquery('english', %(any_word)s),
                           %(options)s) AS headline
        FROM top
        JOIN document_chunks c
          ON c.document_id = top.document_id AND c.chunk_index = top.chunk_index
        ORDER BY top.rank DESC, top.document_id DESC
        """,  # noqa: S608 - fixed SQL fragments; values are parameters
        {
            "org": organization_id,
            "scope_user": scope_user,
            "query": query,
            "any_word": any_word,
            "type_words": Jsonb(DOC_TYPE_WORDS),
            "options": _HEADLINE_OPTIONS,
        },
    )
    return await cur.fetchall()


async def passages_by_meaning(
    conn: AsyncConnection,
    organization_id: int,
    *,
    scope_user: int | None,
    vector: list[float],
    model: str,
) -> list[Row]:
    """The passages nearest in meaning to the query, nearest first."""
    # Filtering (organization, visibility) happens after the HNSW index scan; an
    # iterative scan keeps going until enough rows pass the filter (pgvector 0.8+).
    await conn.execute("SET LOCAL hnsw.iterative_scan = 'relaxed_order'")
    cur = await conn.execute(
        f"""
        SELECT c.document_id, c.chunk_index, c.page_number, c.content,
               1 - (c.embedding <=> %(vector)s::vector) AS similarity
        FROM document_chunks c
        JOIN documents d ON d.organization_id = c.organization_id AND d.id = c.document_id
        WHERE c.organization_id = %(org)s AND c.embedding_model = %(model)s
          AND {DOCUMENT_VISIBLE}
        ORDER BY c.embedding <=> %(vector)s::vector
        LIMIT {CANDIDATES}
        """,  # noqa: S608 - fixed SQL fragments; values are parameters
        {
            "org": organization_id,
            "scope_user": scope_user,
            "vector": vector_literal(vector),
            "model": model,
        },
    )
    rows = await cur.fetchall()
    # relaxed_order may return rows slightly out of order.
    return sorted(rows, key=lambda row: row["similarity"], reverse=True)


async def documents_by_id(
    conn: AsyncConnection, organization_id: int, ids: list[int], scope_user: int | None
) -> list[Row]:
    cur = await conn.execute(
        f"""
        SELECT {DOCUMENT_COLUMNS}
        FROM documents d
        JOIN users u ON u.organization_id = d.organization_id AND u.id = d.uploaded_by
        WHERE {DOCUMENT_VISIBLE} AND d.id = ANY(%(ids)s)
        """,  # noqa: S608 - fixed SQL fragments; values are parameters
        {"org": organization_id, "scope_user": scope_user, "ids": ids},
    )
    return await cur.fetchall()
