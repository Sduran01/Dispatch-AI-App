from datetime import datetime
from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

DocType = Literal[
    "rate_confirmation",
    "bol",
    "pod",
    "invoice",
    "lumper_receipt",
    "w9",
    "insurance",
    "registration",
    "cdl",
    "other",
]
MimeType = Literal["application/pdf", "image/jpeg", "image/png"]
MAX_UPLOAD_BYTES = 25 * 1024 * 1024

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Filename = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
Sha256 = Annotated[str, StringConstraints(to_lower=True, pattern=r"^[0-9a-fA-F]{64}$")]


class LinkTarget(BaseModel):
    """Exactly one of load_id, driver_id, or truck_id."""

    model_config = ConfigDict(extra="forbid")

    load_id: int | None = None
    driver_id: int | None = None
    truck_id: int | None = None

    @model_validator(mode="after")
    def check_single_target(self) -> Self:
        if sum(v is not None for v in (self.load_id, self.driver_id, self.truck_id)) != 1:
            raise ValueError("set exactly one of load_id, driver_id, or truck_id")
        return self


class UploadRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    filename: Filename
    mime_type: MimeType
    size_bytes: int = Field(gt=0, le=MAX_UPLOAD_BYTES, description="At most 25 MB.")
    sha256: Sha256 = Field(description="Hex SHA-256 of the file, for the duplicate warning.")


class DocumentRef(BaseModel):
    id: int
    title: str
    doc_type: DocType
    created_at: datetime
    links: list[str] = Field(description="Labels such as 'Load 48213' or 'Unit 7'.")


class UploadResponse(BaseModel):
    upload_token: str = Field(description="Send to POST /api/documents after uploading.")
    url: str = Field(description="Storage URL for a multipart/form-data POST.")
    fields: dict[str, str] = Field(
        description="Form fields to send before the file field, which must be named 'file'."
    )
    duplicates: list[DocumentRef] = Field(
        description="Documents with the same contents that the caller can see."
    )


class DocumentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    upload_token: str = Field(min_length=1, max_length=4000)
    doc_type: DocType
    title: Title | None = Field(default=None, description="Defaults to the file name.")
    links: list[LinkTarget] = Field(default=[], max_length=20)


class DocumentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Title | None = None
    doc_type: DocType | None = None

    @model_validator(mode="after")
    def check_not_null(self) -> Self:
        for name in ("title", "doc_type"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        return self


class LinkOut(BaseModel):
    id: int
    load_id: int | None
    driver_id: int | None
    truck_id: int | None
    label: str


class UploaderRef(BaseModel):
    id: int
    full_name: str


class ExtractionFlag(BaseModel):
    field: str = Field(description="Form field, e.g. 'rate' or 'stops.0.window_start'.")
    reason: Literal["missing", "uncertain", "invalid"]


class Extraction(BaseModel):
    """Automatic reading of a rate confirmation (FR-2/FR-3)."""

    status: Literal["not_started", "processing", "processed", "failed"]
    error: str | None = Field(description="Why reading failed, when status is failed.")
    fields: dict[str, Any] | None = Field(
        description="Values for the New load form when processed (facility-local times)."
    )
    flags: list[ExtractionFlag] | None = Field(description="Fields that need review.")


class DocumentResponse(BaseModel):
    id: int
    title: str
    doc_type: DocType
    original_filename: str
    mime_type: MimeType
    size_bytes: int
    sha256: str
    status: str
    uploaded_by: UploaderRef
    links: list[LinkOut]
    can_delete: bool = Field(description="Whether the caller may delete this document.")
    extraction: Extraction | None = Field(
        default=None,
        description="Omitted for users without loads.view_all, because it includes the rate.",
    )
    created_at: datetime
    updated_at: datetime


class DocumentPage(BaseModel):
    items: list[DocumentResponse]
    total: int
