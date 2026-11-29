from psycopg import AsyncConnection


async def create(
    conn: AsyncConnection,
    *,
    organization_id: int,
    full_name: str,
    phone: str | None,
    user_id: int | None,
) -> int:
    cur = await conn.execute(
        """
        INSERT INTO drivers (organization_id, full_name, phone, user_id)
        VALUES (%s, %s, %s, %s)
        RETURNING id
        """,
        (organization_id, full_name, phone, user_id),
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
