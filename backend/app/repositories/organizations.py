from psycopg import AsyncConnection


async def create(
    conn: AsyncConnection,
    *,
    name: str,
    usdot_number: str,
    mc_number: str | None,
    join_code: str,
) -> int:
    cur = await conn.execute(
        """
        INSERT INTO organizations (name, usdot_number, mc_number, join_code)
        VALUES (%s, %s, %s, %s)
        RETURNING id
        """,
        (name, usdot_number, mc_number, join_code),
    )
    row = await cur.fetchone()
    return row["id"]


async def usdot_exists(conn: AsyncConnection, usdot_number: str) -> bool:
    cur = await conn.execute("SELECT 1 FROM organizations WHERE usdot_number = %s", (usdot_number,))
    return await cur.fetchone() is not None


async def get_id_by_join_code(conn: AsyncConnection, join_code: str) -> int | None:
    cur = await conn.execute("SELECT id FROM organizations WHERE join_code = %s", (join_code,))
    row = await cur.fetchone()
    return row["id"] if row else None


async def get_join_code(conn: AsyncConnection, organization_id: int) -> str | None:
    cur = await conn.execute(
        "SELECT join_code FROM organizations WHERE id = %s", (organization_id,)
    )
    row = await cur.fetchone()
    return row["join_code"] if row else None


async def set_join_code(conn: AsyncConnection, organization_id: int, join_code: str) -> None:
    await conn.execute(
        "UPDATE organizations SET join_code = %s WHERE id = %s", (join_code, organization_id)
    )
