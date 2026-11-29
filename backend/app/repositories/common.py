from typing import Any

from psycopg import sql

# Load statuses that count as an active assignment of a driver or truck.
ACTIVE_LOAD_STATUSES = ["booked", "dispatched", "in_transit"]


def set_clause(fields: dict[str, Any], allowed: frozenset[str]) -> sql.Composed:
    """``col = %(col)s, ...`` for an UPDATE. Column names come from a fixed allowlist
    and are quoted as identifiers; values are always bound as parameters."""
    unknown = fields.keys() - allowed
    if unknown or not fields:
        raise ValueError(f"Invalid update columns: {sorted(unknown) or 'none'}")
    return sql.SQL(", ").join(
        sql.SQL("{} = {}").format(sql.Identifier(col), sql.Placeholder(col)) for col in fields
    )


def is_active_param(status: str) -> bool | None:
    """Map an ``ActiveStatus`` list filter to an ``is_active`` value; ``None`` means all.
    Used as ``(%(is_active)s::boolean IS NULL OR is_active = %(is_active)s)``."""
    return {"active": True, "inactive": False}.get(status)
