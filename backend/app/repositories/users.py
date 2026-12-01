from typing import Any

from psycopg import AsyncConnection

Row = dict[str, Any]


async def get_by_email(conn: AsyncConnection, email: str) -> Row | None:
    cur = await conn.execute(
        """
        SELECT id, organization_id, email, password_hash, status, is_active
        FROM users
        WHERE email = %s
        """,
        (email,),
    )
    return await cur.fetchone()


async def email_exists(conn: AsyncConnection, email: str) -> bool:
    cur = await conn.execute("SELECT 1 FROM users WHERE email = %s", (email,))
    return await cur.fetchone() is not None


async def get_with_roles(conn: AsyncConnection, user_id: int) -> Row | None:
    """User, organization name, and role names for the current-user context."""
    cur = await conn.execute(
        """
        SELECT u.id, u.organization_id, o.name AS organization_name, u.email,
               u.full_name, u.phone, u.preferred_language, u.status, u.is_active,
               COALESCE(array_agg(r.name ORDER BY r.name) FILTER (WHERE r.name IS NOT NULL),
                        '{}') AS roles
        FROM users u
        JOIN organizations o ON o.id = u.organization_id
        LEFT JOIN user_roles ur ON ur.user_id = u.id
        LEFT JOIN roles r ON r.id = ur.role_id
        WHERE u.id = %s
        GROUP BY u.id, o.name
        """,
        (user_id,),
    )
    return await cur.fetchone()


async def create(
    conn: AsyncConnection,
    *,
    organization_id: int,
    email: str,
    password_hash: str,
    full_name: str,
    phone: str | None,
    status: str,
) -> int:
    cur = await conn.execute(
        """
        INSERT INTO users (organization_id, email, password_hash, full_name, phone, status)
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING id
        """,
        (organization_id, email, password_hash, full_name, phone, status),
    )
    row = await cur.fetchone()
    return row["id"]


async def add_roles(conn: AsyncConnection, user_id: int, role_names: list[str]) -> None:
    await conn.execute(
        """
        INSERT INTO user_roles (user_id, role_id)
        SELECT %s, id FROM roles WHERE name = ANY(%s)
        """,
        (user_id, role_names),
    )


async def list_pending(conn: AsyncConnection, organization_id: int) -> list[Row]:
    cur = await conn.execute(
        """
        SELECT id AS user_id, email, full_name, phone, created_at AS requested_at
        FROM users
        WHERE organization_id = %s AND status = 'pending'
        ORDER BY created_at, id
        """,
        (organization_id,),
    )
    return await cur.fetchall()


async def get_pending_for_update(
    conn: AsyncConnection, organization_id: int, user_id: int
) -> Row | None:
    cur = await conn.execute(
        """
        SELECT id, full_name, phone
        FROM users
        WHERE id = %s AND organization_id = %s AND status = 'pending'
        FOR UPDATE
        """,
        (user_id, organization_id),
    )
    return await cur.fetchone()


async def activate(conn: AsyncConnection, organization_id: int, user_id: int) -> None:
    await conn.execute(
        "UPDATE users SET status = 'active' WHERE id = %s AND organization_id = %s",
        (user_id, organization_id),
    )


async def delete_pending(conn: AsyncConnection, organization_id: int, user_id: int) -> bool:
    """Delete a pending join request. Pending users own no records, so this cannot
    violate RESTRICT foreign keys; user_roles rows are removed by CASCADE."""
    cur = await conn.execute(
        "DELETE FROM users WHERE id = %s AND organization_id = %s AND status = 'pending'",
        (user_id, organization_id),
    )
    return cur.rowcount == 1


async def get_role_names(conn: AsyncConnection, organization_id: int, user_id: int) -> list[str]:
    cur = await conn.execute(
        """
        SELECT r.name
        FROM users u
        JOIN user_roles ur ON ur.user_id = u.id
        JOIN roles r ON r.id = ur.role_id
        WHERE u.id = %s AND u.organization_id = %s
        ORDER BY r.name
        """,
        (user_id, organization_id),
    )
    return [row["name"] for row in await cur.fetchall()]


async def set_active(
    conn: AsyncConnection, organization_id: int, user_id: int, is_active: bool
) -> None:
    await conn.execute(
        "UPDATE users SET is_active = %s WHERE id = %s AND organization_id = %s",
        (is_active, user_id, organization_id),
    )


async def get_password_hash(conn: AsyncConnection, user_id: int) -> str | None:
    """The user's password hash, locked so concurrent password changes are serialized."""
    cur = await conn.execute("SELECT password_hash FROM users WHERE id = %s FOR UPDATE", (user_id,))
    row = await cur.fetchone()
    return row["password_hash"] if row else None


async def set_password_hash(conn: AsyncConnection, user_id: int, password_hash: str) -> None:
    await conn.execute(
        "UPDATE users SET password_hash = %s WHERE id = %s", (password_hash, user_id)
    )


async def set_full_name(conn: AsyncConnection, user_id: int, full_name: str) -> None:
    await conn.execute("UPDATE users SET full_name = %s WHERE id = %s", (full_name, user_id))
