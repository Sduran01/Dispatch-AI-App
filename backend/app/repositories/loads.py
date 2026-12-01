from typing import Any

from psycopg import AsyncConnection, sql

from app.repositories.common import set_clause

Row = dict[str, Any]

_UPDATABLE = frozenset(
    {
        "load_number",
        "broker_id",
        "broker_contact_name",
        "broker_contact_phone",
        "broker_contact_email",
        "rate",
        "commodity",
        "weight_lbs",
        "equipment_type",
        "notes",
        "driver_instructions",
        "driver_notes",
        "driver_id",
        "truck_id",
    }
)
_STOP_COLUMNS = (
    "stop_type",
    "facility_name",
    "address",
    "city",
    "state",
    "zip",
    "timezone",
    "window_start",
    "window_end",
    "reference",
)

# Load with its broker, driver, and truck. Every query filters by organization_id;
# %(driver_user)s, when not NULL, limits rows to loads assigned to that user's
# driver record (driver data scope).
_DETAIL = """
    SELECT l.id, l.organization_id, l.load_number, l.status, l.rate, l.commodity,
           l.weight_lbs, l.equipment_type, l.notes, l.driver_instructions, l.driver_notes,
           l.broker_contact_name,
           l.broker_contact_phone, l.broker_contact_email, l.driver_id, l.truck_id,
           l.created_at, l.updated_at,
           b.id AS broker_id, b.name AS broker_name, b.mc_number AS broker_mc_number,
           b.dot_number AS broker_dot_number,
           d.full_name AS driver_full_name, t.unit_number AS truck_unit_number
    FROM loads l
    LEFT JOIN brokers b ON b.id = l.broker_id
    LEFT JOIN drivers d ON d.organization_id = l.organization_id AND d.id = l.driver_id
    LEFT JOIN trucks t ON t.organization_id = l.organization_id AND t.id = l.truck_id
    WHERE l.organization_id = %(org)s
      AND (%(driver_user)s::bigint IS NULL OR d.user_id = %(driver_user)s)
"""


async def get(
    conn: AsyncConnection, organization_id: int, load_id: int, driver_user: int | None
) -> Row | None:
    cur = await conn.execute(
        _DETAIL + " AND l.id = %(id)s",
        {"org": organization_id, "driver_user": driver_user, "id": load_id},
    )
    return await cur.fetchone()


async def lock(conn: AsyncConnection, organization_id: int, load_id: int) -> Row | None:
    """Lock a load for an update, status change, or delete."""
    cur = await conn.execute(
        """
        SELECT id, status, driver_id, truck_id FROM loads
        WHERE id = %s AND organization_id = %s
        FOR UPDATE
        """,
        (load_id, organization_id),
    )
    return await cur.fetchone()


async def list_stops(conn: AsyncConnection, load_id: int) -> list[Row]:
    cur = await conn.execute(
        """
        SELECT id, stop_order, stop_type, facility_name, address, city, state, zip,
               timezone, window_start, window_end, reference
        FROM load_stops
        WHERE load_id = %s
        ORDER BY stop_order
        """,
        (load_id,),
    )
    return await cur.fetchall()


async def list_for_org(
    conn: AsyncConnection,
    organization_id: int,
    *,
    driver_user: int | None,
    statuses: list[str] | None,
    driver_id: int | None,
    truck_id: int | None,
    load_number: str | None,
    limit: int,
    offset: int,
) -> tuple[list[Row], int]:
    """Loads with their first pickup and last delivery, newest first pickup first.
    Returns (rows, total matching rows)."""
    cur = await conn.execute(
        """
        SELECT l.id, l.load_number, l.status, l.rate, l.equipment_type, l.updated_at,
               l.driver_id, d.full_name AS driver_full_name,
               l.truck_id, t.unit_number AS truck_unit_number,
               b.name AS broker_name, b.mc_number AS broker_mc_number,
               b.dot_number AS broker_dot_number,
               fp.city AS pickup_city, fp.state AS pickup_state,
               fp.timezone AS pickup_timezone, fp.window_start AS pickup_window_start,
               ld.city AS delivery_city, ld.state AS delivery_state,
               ld.timezone AS delivery_timezone, ld.window_start AS delivery_window_start,
               count(*) OVER () AS total
        FROM loads l
        LEFT JOIN brokers b ON b.id = l.broker_id
        LEFT JOIN drivers d ON d.organization_id = l.organization_id AND d.id = l.driver_id
        LEFT JOIN trucks t ON t.organization_id = l.organization_id AND t.id = l.truck_id
        LEFT JOIN LATERAL (
            SELECT city, state, timezone, window_start FROM load_stops
            WHERE load_id = l.id AND stop_type = 'pickup'
            ORDER BY stop_order LIMIT 1
        ) fp ON true
        LEFT JOIN LATERAL (
            SELECT city, state, timezone, window_start FROM load_stops
            WHERE load_id = l.id AND stop_type = 'delivery'
            ORDER BY stop_order DESC LIMIT 1
        ) ld ON true
        WHERE l.organization_id = %(org)s
          AND (%(driver_user)s::bigint IS NULL OR d.user_id = %(driver_user)s)
          AND (%(statuses)s::text[] IS NULL OR l.status = ANY(%(statuses)s))
          AND (%(driver_id)s::bigint IS NULL OR l.driver_id = %(driver_id)s)
          AND (%(truck_id)s::bigint IS NULL OR l.truck_id = %(truck_id)s)
          AND (%(load_number)s::text IS NULL OR l.load_number = %(load_number)s)
        ORDER BY fp.window_start DESC NULLS LAST, l.created_at DESC, l.id DESC
        LIMIT %(limit)s OFFSET %(offset)s
        """,
        {
            "org": organization_id,
            "driver_user": driver_user,
            "statuses": statuses,
            "driver_id": driver_id,
            "truck_id": truck_id,
            "load_number": load_number,
            "limit": limit,
            "offset": offset,
        },
    )
    rows = await cur.fetchall()
    if rows:
        return rows, rows[0]["total"]
    if offset == 0:
        return [], 0
    # Past the last page: count separately so clients still get the total.
    _, total = await list_for_org(
        conn,
        organization_id,
        driver_user=driver_user,
        statuses=statuses,
        driver_id=driver_id,
        truck_id=truck_id,
        load_number=load_number,
        limit=1,
        offset=0,
    )
    return [], total


async def create(conn: AsyncConnection, *, organization_id: int, created_by: int, **fields) -> int:
    columns = ["organization_id", "created_by", *fields]
    unknown = fields.keys() - _UPDATABLE
    if unknown:
        raise ValueError(f"Invalid load columns: {sorted(unknown)}")
    query = sql.SQL("INSERT INTO loads ({cols}) VALUES ({vals}) RETURNING id").format(
        cols=sql.SQL(", ").join(sql.Identifier(c) for c in columns),
        vals=sql.SQL(", ").join(sql.Placeholder(c) for c in columns),
    )
    cur = await conn.execute(
        query, {"organization_id": organization_id, "created_by": created_by, **fields}
    )
    row = await cur.fetchone()
    return row["id"]


async def update(
    conn: AsyncConnection, organization_id: int, load_id: int, fields: dict[str, Any]
) -> None:
    query = sql.SQL(
        "UPDATE loads SET {set} WHERE id = %(id)s AND organization_id = %(org)s"
    ).format(set=set_clause(fields, _UPDATABLE))
    await conn.execute(query, {**fields, "id": load_id, "org": organization_id})


async def set_status(
    conn: AsyncConnection, organization_id: int, load_id: int, status: str
) -> None:
    await conn.execute(
        "UPDATE loads SET status = %s WHERE id = %s AND organization_id = %s",
        (status, load_id, organization_id),
    )


async def delete(conn: AsyncConnection, organization_id: int, load_id: int) -> None:
    """Hard delete; load_stops and document_links go with it (ON DELETE CASCADE)."""
    await conn.execute(
        "DELETE FROM loads WHERE id = %s AND organization_id = %s", (load_id, organization_id)
    )


async def replace_stops(conn: AsyncConnection, load_id: int, stops: list[dict[str, Any]]) -> None:
    """Replace all stops; stop_order follows the list order (1, 2, ...)."""
    await conn.execute("DELETE FROM load_stops WHERE load_id = %s", (load_id,))
    query = sql.SQL("INSERT INTO load_stops (load_id, stop_order, {cols}) VALUES ({vals})").format(
        cols=sql.SQL(", ").join(sql.Identifier(c) for c in _STOP_COLUMNS),
        vals=sql.SQL(", ").join(sql.Placeholder() for _ in range(len(_STOP_COLUMNS) + 2)),
    )
    async with conn.cursor() as cur:
        await cur.executemany(
            query,
            [
                (load_id, order, *(stop[c] for c in _STOP_COLUMNS))
                for order, stop in enumerate(stops, start=1)
            ],
        )
