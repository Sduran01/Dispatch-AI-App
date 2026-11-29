from datetime import datetime
from typing import Any

from psycopg import AsyncConnection

Row = dict[str, Any]


async def create(
    conn: AsyncConnection, *, user_id: int, token_hash: str, expires_at: datetime
) -> None:
    await conn.execute(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (%s, %s, %s)",
        (user_id, token_hash, expires_at),
    )


async def get_by_hash_for_update(conn: AsyncConnection, token_hash: str) -> Row | None:
    cur = await conn.execute(
        """
        SELECT id, user_id, expires_at, revoked_at, expires_at <= now() AS is_expired
        FROM refresh_tokens
        WHERE token_hash = %s
        FOR UPDATE
        """,
        (token_hash,),
    )
    return await cur.fetchone()


async def revoke(conn: AsyncConnection, token_id: int) -> None:
    await conn.execute(
        "UPDATE refresh_tokens SET revoked_at = now() WHERE id = %s AND revoked_at IS NULL",
        (token_id,),
    )


async def revoke_all_for_user(conn: AsyncConnection, user_id: int) -> None:
    await conn.execute(
        "UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = %s AND revoked_at IS NULL",
        (user_id,),
    )
