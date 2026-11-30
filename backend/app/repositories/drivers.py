from typing import Any

from psycopg import AsyncConnection, sql

from app.repositories.common import ACTIVE_LOAD_STATUSES, is_active_param, set_clause

Row = dict[str, Any]

# Driver plus its current truck (truck_id / truck_unit_number are NULL when unassigned).
_SELECT = """
    SELECT d.id, d.organization_id, d.user_id, d.full_name, d.phone, d.cdl_number,
           d.is_active, d.created_at, d.updated_at,
           t.id AS truck_id, t.unit_number AS truck_unit_number
    FROM drivers d
    LEFT JOIN trucks t
           ON t.organization_id = d.organization_id AND t.id = d.current_truck_id
"""
_UPDATABLE = frozenset({"full_name", "phone", "cdl_number", "current_truck_id"})


async def create(
    conn: AsyncConnection,
    *,
    organization_id: int,
    full_name: str,
    phone: str | None,
    user_id: int | None,
    cdl_number: str | None = None,
    current_truck_id: int | None = None,
) -> int:
    cur = await conn.execute(
        """
        INSERT INTO drivers
            (organization_id, full_name, phone, user_id, cdl_number, current_truck_id)
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING id
        """,
        (organization_id, full_name, phone, user_id, cdl_number, current_truck_id),
    )
    row = await cur.fetchone()
    return row["id"]


async def link_user(
    conn: AsyncConnection, *, organization_id: int, driver_id: int, user_id: int
) -> bool:
    """Link a user to an existing active driver record that has no user yet."""
    cur = await conn.execute(
        """
        UPDATE drivers
        SET user_id = %s
        WHERE id = %s AND organization_id = %s AND user_id IS NULL AND is_active
        """,
        (user_id, driver_id, organization_id),
    )
    return cur.rowcount == 1


async def list_for_org(conn: AsyncConnection, organization_id: int, status: str) -> list[Row]:
    cur = await conn.execute(
        _SELECT
        + """
        WHERE d.organization_id = %(org)s
          AND (%(is_active)s::boolean IS NULL OR d.is_active = %(is_active)s)
        ORDER BY d.full_name, d.id
        """,
        {"org": organization_id, "is_active": is_active_param(status)},
    )
    return await cur.fetchall()


async def get(conn: AsyncConnection, organization_id: int, driver_id: int) -> Row | None:
    cur = await conn.execute(
        _SELECT + " WHERE d.id = %s AND d.organization_id = %s",
        (driver_id, organization_id),
    )
    return await cur.fetchone()


async def get_by_user(conn: AsyncConnection, organization_id: int, user_id: int) -> Row | None:
    cur = await conn.execute(
        _SELECT + " WHERE d.user_id = %s AND d.organization_id = %s",
        (user_id, organization_id),
    )
    return await cur.fetchone()


async def lock(conn: AsyncConnection, organization_id: int, driver_id: int) -> Row | None:
    """Lock the driver row for a status change or truck assignment."""
    cur = await conn.execute(
        """
        SELECT id, user_id, is_active FROM drivers
        WHERE id = %s AND organization_id = %s
        FOR UPDATE
        """,
        (driver_id, organization_id),
    )
    return await cur.fetchone()


async def update(
    conn: AsyncConnection, organization_id: int, driver_id: int, fields: dict[str, Any]
) -> None:
    query = sql.SQL(
        "UPDATE drivers SET {set} WHERE id = %(id)s AND organization_id = %(org)s"
    ).format(set=set_clause(fields, _UPDATABLE))
    await conn.execute(query, {**fields, "id": driver_id, "org": organization_id})


async def set_active(
    conn: AsyncConnection, organization_id: int, driver_id: int, is_active: bool
) -> None:
    """Set the driver's status. Deactivation also clears the current truck."""
    await conn.execute(
        """
        UPDATE drivers
        SET is_active = %(active)s,
            current_truck_id = CASE WHEN %(active)s THEN current_truck_id END
        WHERE id = %(id)s AND organization_id = %(org)s
        """,
        {"active": is_active, "id": driver_id, "org": organization_id},
    )


async def has_active_loads(conn: AsyncConnection, organization_id: int, driver_id: int) -> bool:
    cur = await conn.execute(
        """
        SELECT 1 FROM loads
        WHERE organization_id = %s AND driver_id = %s AND status = ANY(%s)
        LIMIT 1
        """,
        (organization_id, driver_id, ACTIVE_LOAD_STATUSES),
    )
    return await cur.fetchone() is not None


async def lock_if_assignable(conn: AsyncConnection, organization_id: int, driver_id: int) -> bool:
    """Lock an active driver in the organization against concurrent deactivation (FOR SHARE
    conflicts with the FOR UPDATE taken by deactivate). False if not assignable."""
    cur = await conn.execute(
        "SELECT 1 FROM drivers WHERE id = %s AND organization_id = %s AND is_active FOR SHARE",
        (driver_id, organization_id),
    )
    return await cur.fetchone() is not None
