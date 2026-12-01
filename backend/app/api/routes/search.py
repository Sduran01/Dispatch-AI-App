"""Hybrid search (FR-5). See services/search.py for matching, ranking, and scope."""

from typing import Annotated, Any

from fastapi import APIRouter, Query

from app.api.deps import CurrentUserDep, DbConn, SearchAIDep, SettingsDep
from app.schemas.search import SearchResponse
from app.services import search

router = APIRouter(tags=["search"])


def _place(city: str | None, state: str | None) -> str | None:
    return f"{city}, {state}" if city else None


def _load(row: dict[str, Any]) -> dict[str, Any]:
    return {
        **row,
        "origin": _place(row["origin_city"], row["origin_state"]),
        "destination": _place(row["destination_city"], row["destination_state"]),
    }


@router.get("", response_model=SearchResponse)
async def search_everything(
    user: CurrentUserDep,
    conn: DbConn,
    settings: SettingsDep,
    ai: SearchAIDep,
    q: Annotated[str, Query(min_length=1, max_length=200)],
    limit: Annotated[int, Query(ge=1, le=20, description="Results per group.")] = 5,
) -> SearchResponse:
    """Search loads, drivers, trucks, and documents at once.

    Records match when every word of `q` appears in them. Documents also match by the
    words in their text and, when an embedding provider is configured, by meaning
    (`semantic` true). Each group returns up to `limit` results, best first, and
    `has_more` when there are more. Drivers and trucks are only searched with
    drivers.manage and trucks.manage; loads and documents follow the caller's scope."""
    result = await search.search_all(conn, user, settings, ai.embedder, q, limit)
    result["loads"]["items"] = [_load(row) for row in result["loads"]["items"]]
    return SearchResponse.model_validate(result)
