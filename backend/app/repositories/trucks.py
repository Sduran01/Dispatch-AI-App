from typing import Any

from psycopg import AsyncConnection, sql

from app.repositories.common import ACTIVE_LOAD_STATUSES, is_active_param, set_clause

Row = dict[str, Any]

_COLUMNS = "id, unit_number, vin, plate, equipment_type, is_active, created_at, updated_at"
_UPDATABLE = frozenset({"unit_number", "vin", "plate", "equipment_type"})


async def list_for_org(conn: AsyncConnection, organization_id: int, status: str) -> list[Row]:
    cur = await conn.execute(
        f"""
        SELECT {_COLUMNS}
        FROM trucks
        WHERE organization_id = %(org)s
          AND (%(is_active)s::boolean IS NULL OR is_active = %(is_active)s)
        ORDER BY unit_number, id
        """,  # noqa: S608 - fixed column list, values are parameters
        {"org": organization_id, "is_active": is_active_param(status)},
    )
    return await cur.fetchall()


async def get(
    conn: AsyncConnection, organization_id: int, truck_id: int, *, for_update: bool = False
) -> Row | None:
    lock = "FOR UPDATE" if for_update else ""
    cur = await conn.execute(
        f"SELECT {_COLUMNS} FROM trucks WHERE id = %s AND organization_id = %s {lock}",  # noqa: S608
        (truck_id, organization_id),
    )
    return await cur.fetchone()


async def lock_if_assignable(conn: AsyncConnection, organization_id: int, truck_id: int) -> bool:
    """Lock an active truck in the organization against concurrent deactivation (FOR SHARE
    conflicts with the FOR UPDATE taken by deactivate). False if not assignable."""
    cur = await conn.execute(
        "SELECT 1 FROM trucks WHERE id = %s AND organization_id = %s AND is_active FOR SHARE",
        (truck_id, organization_id),
    )
    return await cur.fetchone() is not None


async def create(
    conn: AsyncConnection,
    *,
    organization_id: int,
    unit_number: str,
    vin: str | None,
    plate: str | None,
    equipment_type: str | None,
) -> Row:
    cur = await conn.execute(
        f"""
        INSERT INTO trucks (organization_id, unit_number, vin, plate, equipment_type)
        VALUES (%s, %s, %s, %s, %s)
        RETURNING {_COLUMNS}
        """,  # noqa: S608
        (organization_id, unit_number, vin, plate, equipment_type),
    )
    return await cur.fetchone()


async def update(
    conn: AsyncConnection, organization_id: int, truck_id: int, fields: dict[str, Any]
) -> Row | None:
    query = sql.SQL(
        "UPDATE trucks SET {set} WHERE id = %(id)s AND organization_id = %(org)s RETURNING {cols}"
    ).format(set=set_clause(fields, _UPDATABLE), cols=sql.SQL(_COLUMNS))
    cur = await conn.execute(query, {**fields, "id": truck_id, "org": organization_id})
    return await cur.fetchone()


async def set_active(
    conn: AsyncConnection, organization_id: int, truck_id: int, is_active: bool
) -> Row | None:
    cur = await conn.execute(
        f"""
        UPDATE trucks SET is_active = %s
        WHERE id = %s AND organization_id = %s
        RETURNING {_COLUMNS}
        """,  # noqa: S608
        (is_active, truck_id, organization_id),
    )
    return await cur.fetchone()


async def has_active_loads(conn: AsyncConnection, organization_id: int, truck_id: int) -> bool:
    cur = await conn.execute(
        """
        SELECT 1 FROM loads
        WHERE organization_id = %s AND truck_id = %s AND status = ANY(%s)
        LIMIT 1
        """,
        (organization_id, truck_id, ACTIVE_LOAD_STATUSES),
    )
    return await cur.fetchone() is not None


async def unassign_from_drivers(conn: AsyncConnection, organization_id: int, truck_id: int) -> None:
    await conn.execute(
        """
        UPDATE drivers SET current_truck_id = NULL
        WHERE organization_id = %s AND current_truck_id = %s
        """,
        (organization_id, truck_id),
    )
