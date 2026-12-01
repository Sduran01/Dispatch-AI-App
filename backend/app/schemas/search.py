from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.schemas.common import EquipmentType
from app.schemas.documents import DocType, LinkOut
from app.schemas.loads import LoadStatus


class LoadHit(BaseModel):
    id: int
    load_number: str
    status: LoadStatus
    broker_name: str | None
    origin: str | None
    destination: str | None
    pickup_at: datetime | None
    driver_name: str | None
    truck_unit_number: str | None


class DriverHit(BaseModel):
    id: int
    full_name: str
    phone: str | None
    is_active: bool
    truck_unit_number: str | None


class TruckHit(BaseModel):
    id: int
    unit_number: str
    equipment_type: EquipmentType | None
    plate: str | None
    is_active: bool
    driver_names: str | None


class SnippetPart(BaseModel):
    text: str
    match: bool


class DocumentHit(BaseModel):
    id: int
    title: str
    doc_type: DocType
    created_at: datetime
    links: list[LinkOut]
    # How it was found: by title (or file name or type), by words in its text, or by
    # meaning. The passage shown is the best text match, else the closest in meaning.
    matched: list[Literal["title", "text", "meaning"]]
    page_number: int | None
    snippet: list[SnippetPart]


class LoadHits(BaseModel):
    items: list[LoadHit]
    has_more: bool


class DriverHits(BaseModel):
    items: list[DriverHit]
    has_more: bool


class TruckHits(BaseModel):
    items: list[TruckHit]
    has_more: bool


class DocumentHits(BaseModel):
    items: list[DocumentHit]
    has_more: bool


class SearchResponse(BaseModel):
    query: str
    # False when searching by keyword only (no embedding provider, or it failed).
    semantic: bool
    loads: LoadHits
    drivers: DriverHits
    trucks: TruckHits
    documents: DocumentHits
