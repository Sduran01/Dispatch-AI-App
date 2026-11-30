from typing import Any

from psycopg import AsyncConnection

Row = dict[str, Any]

# Brokers are global (shared across organizations). Organization-facing flows only
# insert or match them; they never edit shared broker data.


async def find_by_identifier(conn: AsyncConnection, column: str, value: str) -> int | None:
    if column not in ("mc_number", "dot_number"):
        raise ValueError(f"Unknown broker identifier: {column}")
    cur = await conn.execute(
        f"SELECT id FROM brokers WHERE {column} = %s",  # noqa: S608 - column from fixed set
        (value,),
    )
    row = await cur.fetchone()
    return row["id"] if row else None


async def create(
    conn: AsyncConnection, *, name: str, mc_number: str | None, dot_number: str | None
) -> int:
    cur = await conn.execute(
        "INSERT INTO brokers (name, mc_number, dot_number) VALUES (%s, %s, %s) RETURNING id",
        (name, mc_number, dot_number),
    )
    row = await cur.fetchone()
    return row["id"]
