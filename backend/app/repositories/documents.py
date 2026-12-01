from typing import Any

from psycopg import AsyncConnection, sql
from psycopg.types.json import Jsonb

from app.core.permissions import DISPATCHER_ONLY_DOC_TYPES
from app.repositories.common import set_clause

Row = dict[str, Any]

_UPDATABLE = frozenset({"title", "doc_type"})

_DISPATCHER_ONLY = ", ".join(f"'{doc_type}'" for doc_type in sorted(DISPATCHER_ONLY_DOC_TYPES))

# The one definition of which documents a user may see (requirements §6, Documents).
# Every document query uses it: lists, detail, file downloads, duplicate checks,
# title, full-text, and semantic search, and (later) agent retrieval.
#
# In the driver data scope (%(scope_user)s not NULL) a user sees documents they
# uploaded and documents a dispatcher shared with them by linking them to their own
# driver record, never dispatcher-only types (rate confirmations). Being assigned to
# a load or truck does not grant access to its documents. Soft-deleted documents are
# always excluded.
VISIBLE = f"""
    d.organization_id = %(org)s
    AND d.deleted_at IS NULL
    AND (
        %(scope_user)s::bigint IS NULL
        OR (
            d.doc_type NOT IN ({_DISPATCHER_ONLY})
            AND (
                d.uploaded_by = %(scope_user)s
                OR EXISTS (
                    SELECT 1
                    FROM document_links dl
                    JOIN drivers me ON me.organization_id = dl.organization_id
                                   AND me.id = dl.driver_id
                    WHERE dl.document_id = d.id AND me.user_id = %(scope_user)s
                )
            )
        )
    )
"""  # noqa: S608 - fixed literals from DISPATCHER_ONLY_DOC_TYPES

# A read still "processing" after this long is treated as failed (e.g. the server
# restarted mid-read) and can be started again.
EXTRACTION_STALE_AFTER = "5 minutes"

COLUMNS = f"""
    d.id, d.title, d.doc_type, d.original_filename, d.mime_type, d.size_bytes, d.sha256,
    d.status, d.processing_error, d.extracted_fields, d.storage_key, d.uploaded_by,
    u.full_name AS uploaded_by_name, d.created_at, d.updated_at,
    (d.status = 'processing'
     AND d.updated_at < now() - interval '{EXTRACTION_STALE_AFTER}') AS extraction_stale
"""


async def create(
    conn: AsyncConnection,
    *,
    organization_id: int,
    uploaded_by: int,
    doc_type: str,
    title: str,
    original_filename: str,
    mime_type: str,
    size_bytes: int,
    storage_key: str,
    sha256: str,
) -> int:
    cur = await conn.execute(
        """
        INSERT INTO documents (organization_id, uploaded_by, doc_type, title, original_filename,
                               mime_type, size_bytes, storage_key, sha256)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        RETURNING id
        """,
        (
            organization_id,
            uploaded_by,
            doc_type,
            title,
            original_filename,
            mime_type,
            size_bytes,
            storage_key,
            sha256,
        ),
    )
    row = await cur.fetchone()
    return row["id"]


async def storage_key_exists(conn: AsyncConnection, storage_key: str) -> bool:
    cur = await conn.execute("SELECT 1 FROM documents WHERE storage_key = %s", (storage_key,))
    return await cur.fetchone() is not None


async def get(
    conn: AsyncConnection, organization_id: int, document_id: int, scope_user: int | None
) -> Row | None:
    cur = await conn.execute(
        f"""
        SELECT {COLUMNS}
        FROM documents d
        JOIN users u ON u.organization_id = d.organization_id AND u.id = d.uploaded_by
        WHERE {VISIBLE} AND d.id = %(id)s
        """,  # noqa: S608 - fixed SQL fragments; values are parameters
        {"org": organization_id, "scope_user": scope_user, "id": document_id},
    )
    return await cur.fetchone()


async def list_for_org(
    conn: AsyncConnection,
    organization_id: int,
    *,
    scope_user: int | None,
    load_id: int | None = None,
    driver_id: int | None = None,
    truck_id: int | None = None,
    doc_type: str | None = None,
    unlinked: bool = False,
    attached_to: str | None = None,
    sha256: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[Row], int]:
    cur = await conn.execute(
        f"""
        SELECT {COLUMNS}, count(*) OVER () AS total
        FROM documents d
        JOIN users u ON u.organization_id = d.organization_id AND u.id = d.uploaded_by
        WHERE {VISIBLE}
          AND (%(doc_type)s::text IS NULL OR d.doc_type = %(doc_type)s)
          AND (%(sha256)s::text IS NULL OR d.sha256 = %(sha256)s)
          AND (%(load_id)s::bigint IS NULL OR EXISTS (
                SELECT 1 FROM document_links l
                WHERE l.document_id = d.id AND l.load_id = %(load_id)s))
          AND (%(driver_id)s::bigint IS NULL OR EXISTS (
                SELECT 1 FROM document_links l
                WHERE l.document_id = d.id AND l.driver_id = %(driver_id)s))
          AND (%(truck_id)s::bigint IS NULL OR EXISTS (
                SELECT 1 FROM document_links l
                WHERE l.document_id = d.id AND l.truck_id = %(truck_id)s))
          AND (NOT %(unlinked)s OR NOT EXISTS (
                SELECT 1 FROM document_links l WHERE l.document_id = d.id))
          AND (%(attached_to)s::text IS NULL
               OR (%(attached_to)s = 'none' AND NOT EXISTS (
                     SELECT 1 FROM document_links l WHERE l.document_id = d.id))
               OR (%(attached_to)s = 'load' AND EXISTS (
                     SELECT 1 FROM document_links l
                     WHERE l.document_id = d.id AND l.load_id IS NOT NULL))
               OR (%(attached_to)s = 'driver' AND EXISTS (
                     SELECT 1 FROM document_links l
                     WHERE l.document_id = d.id AND l.driver_id IS NOT NULL))
               OR (%(attached_to)s = 'truck' AND EXISTS (
                     SELECT 1 FROM document_links l
                     WHERE l.document_id = d.id AND l.truck_id IS NOT NULL)))
        ORDER BY d.created_at DESC, d.id DESC
        LIMIT %(limit)s OFFSET %(offset)s
        """,  # noqa: S608 - fixed SQL fragments; values are parameters
        {
            "org": organization_id,
            "scope_user": scope_user,
            "doc_type": doc_type,
            "sha256": sha256,
            "load_id": load_id,
            "driver_id": driver_id,
            "truck_id": truck_id,
            "unlinked": unlinked,
            "attached_to": attached_to,
            "limit": limit,
            "offset": offset,
        },
    )
    rows = await cur.fetchall()
    return rows, (rows[0]["total"] if rows else 0)


async def links_for(
    conn: AsyncConnection, organization_id: int, document_ids: list[int], scope_user: int | None
) -> list[Row]:
    """Links of the given documents with display labels. In the driver data scope,
    only links to the user's own driver record and loads are returned."""
    cur = await conn.execute(
        """
        SELECT dl.id, dl.document_id, dl.load_id, dl.driver_id, dl.truck_id,
               lo.load_number, dr.full_name AS driver_name, t.unit_number
        FROM document_links dl
        LEFT JOIN loads lo ON lo.organization_id = dl.organization_id AND lo.id = dl.load_id
        LEFT JOIN drivers dr ON dr.organization_id = dl.organization_id AND dr.id = dl.driver_id
        LEFT JOIN trucks t ON t.organization_id = dl.organization_id AND t.id = dl.truck_id
        LEFT JOIN drivers me ON me.organization_id = dl.organization_id
                            AND me.user_id = %(scope_user)s
        WHERE dl.organization_id = %(org)s AND dl.document_id = ANY(%(ids)s)
          AND (%(scope_user)s::bigint IS NULL OR dl.driver_id = me.id OR lo.driver_id = me.id)
        ORDER BY dl.created_at, dl.id
        """,
        {"org": organization_id, "ids": document_ids, "scope_user": scope_user},
    )
    return await cur.fetchall()


async def add_link(
    conn: AsyncConnection,
    organization_id: int,
    document_id: int,
    *,
    load_id: int | None,
    driver_id: int | None,
    truck_id: int | None,
) -> int:
    cur = await conn.execute(
        """
        INSERT INTO document_links (organization_id, document_id, load_id, driver_id, truck_id)
        VALUES (%s, %s, %s, %s, %s)
        RETURNING id
        """,
        (organization_id, document_id, load_id, driver_id, truck_id),
    )
    row = await cur.fetchone()
    return row["id"]


async def delete_link(
    conn: AsyncConnection, organization_id: int, document_id: int, link_id: int
) -> bool:
    cur = await conn.execute(
        "DELETE FROM document_links WHERE id = %s AND document_id = %s AND organization_id = %s",
        (link_id, document_id, organization_id),
    )
    return cur.rowcount == 1


async def update(
    conn: AsyncConnection, organization_id: int, document_id: int, fields: dict[str, Any]
) -> None:
    query = sql.SQL(
        "UPDATE documents SET {set} WHERE id = %(id)s AND organization_id = %(org)s"
    ).format(set=set_clause(fields, _UPDATABLE))
    await conn.execute(query, {**fields, "id": document_id, "org": organization_id})


async def soft_delete(conn: AsyncConnection, organization_id: int, document_id: int) -> None:
    await conn.execute(
        """
        UPDATE documents SET deleted_at = now()
        WHERE id = %s AND organization_id = %s AND deleted_at IS NULL
        """,
        (document_id, organization_id),
    )


async def own_driver_id(conn: AsyncConnection, organization_id: int, user_id: int) -> int | None:
    cur = await conn.execute(
        "SELECT id FROM drivers WHERE organization_id = %s AND user_id = %s",
        (organization_id, user_id),
    )
    row = await cur.fetchone()
    return row["id"] if row else None


async def begin_extraction(conn: AsyncConnection, organization_id: int, document_id: int) -> bool:
    """Mark the document as being read. False if a read is already in progress (and
    not stale), so a double click doesn't start two reads."""
    cur = await conn.execute(
        f"""
        UPDATE documents
        SET status = 'processing', processing_error = NULL
        WHERE id = %s AND organization_id = %s AND deleted_at IS NULL
          AND (status <> 'processing'
               OR updated_at < now() - interval '{EXTRACTION_STALE_AFTER}')
        RETURNING id
        """,  # noqa: S608 - constant interval
        (document_id, organization_id),
    )
    return await cur.fetchone() is not None


async def get_for_extraction(conn: AsyncConnection, document_id: int) -> Row | None:
    """The file and the receiving carrier (the organization) of a document being read."""
    cur = await conn.execute(
        """
        SELECT d.storage_key, d.mime_type, d.original_filename,
               o.name AS carrier_name, o.mc_number AS carrier_mc, o.usdot_number AS carrier_usdot
        FROM documents d
        JOIN organizations o ON o.id = d.organization_id
        WHERE d.id = %s
        """,
        (document_id,),
    )
    return await cur.fetchone()


async def finish_extraction(
    conn: AsyncConnection, document_id: int, result: dict[str, Any]
) -> None:
    await conn.execute(
        """
        UPDATE documents
        SET status = 'processed', extracted_fields = %s, processing_error = NULL
        WHERE id = %s AND status = 'processing'
        """,
        (Jsonb(result), document_id),
    )


async def fail_extraction(conn: AsyncConnection, document_id: int, message: str) -> None:
    await conn.execute(
        """
        UPDATE documents SET status = 'failed', processing_error = %s
        WHERE id = %s AND status = 'processing'
        """,
        (message, document_id),
    )
