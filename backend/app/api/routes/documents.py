"""Documents. Uploads go straight to storage through presigned POSTs; see
services/documents.py for the flow, permissions, and the driver data scope."""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, BackgroundTasks, Query, Request, status
from fastapi.responses import RedirectResponse, Response

from app.api.deps import CurrentUserDep, DbConn, ExtractorDep, S3Dep, SearchAIDep, SettingsDep
from app.schemas.documents import (
    DocType,
    DocumentCreate,
    DocumentPage,
    DocumentRef,
    DocumentResponse,
    DocumentUpdate,
    Extraction,
    LinkOut,
    LinkTarget,
    UploaderRef,
    UploadRequest,
    UploadResponse,
)
from app.services import documents, extraction, search_index
from app.services.auth import CurrentUser

router = APIRouter(tags=["documents"])


def to_response(row: dict[str, Any], user: CurrentUser) -> DocumentResponse:
    # Extraction results include the rate: only for users who may see rates. Leaving
    # the field unset omits it from the JSON (response_model_exclude_unset).
    extra: dict[str, Any] = {}
    if row["doc_type"] == "rate_confirmation" and extraction.can_see_results(user):
        extra["extraction"] = Extraction(**extraction.extraction_view(row))
    return DocumentResponse(
        id=row["id"],
        title=row["title"],
        doc_type=row["doc_type"],
        original_filename=row["original_filename"],
        mime_type=row["mime_type"],
        size_bytes=row["size_bytes"],
        sha256=row["sha256"],
        status=row["status"],
        uploaded_by=UploaderRef(id=row["uploaded_by"], full_name=row["uploaded_by_name"]),
        links=[
            LinkOut(
                id=link["id"],
                load_id=link["load_id"],
                driver_id=link["driver_id"],
                truck_id=link["truck_id"],
                label=link["label"],
            )
            for link in row["links"]
        ],
        can_delete=row["can_delete"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        **extra,
    )


@router.post("/uploads", response_model=UploadResponse)
async def start_upload(
    body: UploadRequest, user: CurrentUserDep, conn: DbConn, s3: S3Dep, settings: SettingsDep
) -> UploadResponse:
    """Step 1: get a presigned POST for exactly this file (PDF, JPEG, or PNG, at most
    25 MB) and an upload token. Also lists documents with the same SHA-256 that the
    caller can see, so the UI can warn about duplicates."""
    result = await documents.start_upload(conn, user, s3, settings, body)
    return UploadResponse(
        upload_token=result["upload_token"],
        url=result["url"],
        fields=result["fields"],
        duplicates=[
            DocumentRef(
                id=row["id"],
                title=row["title"],
                doc_type=row["doc_type"],
                created_at=row["created_at"],
                links=[link["label"] for link in row["links"]],
            )
            for row in result["duplicates"]
        ],
    )


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=DocumentResponse,
    response_model_exclude_unset=True,
)
async def finalize_upload(
    body: DocumentCreate,
    user: CurrentUserDep,
    conn: DbConn,
    request: Request,
    background: BackgroundTasks,
    s3: S3Dep,
    settings: SettingsDep,
    ai: SearchAIDep,
) -> DocumentResponse:
    """Step 3, after uploading the file to storage: verify it and save the document with
    its links. Without links, the document is organization-level. Its text is then
    indexed for search in the background."""
    document = await documents.finalize_upload(conn, user, s3, settings, body)
    # Runs after the response, once this request's transaction has committed.
    background.add_task(
        search_index.index_document,
        request.app.state.db_pool,
        s3,
        settings,
        ai,
        document["id"],
    )
    return to_response(document, user)


@router.get("", response_model=DocumentPage, response_model_exclude_unset=True)
async def list_documents(
    user: CurrentUserDep,
    conn: DbConn,
    load_id: int | None = None,
    driver_id: int | None = None,
    truck_id: int | None = None,
    doc_type: DocType | None = None,
    unlinked: Annotated[bool, Query(description="Only documents with no links.")] = False,
    attached_to: Annotated[
        Literal["load", "driver", "truck", "none"] | None,
        Query(description="Documents attached to any load, driver, or truck, or to nothing."),
    ] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> DocumentPage:
    rows, total = await documents.list_documents(
        conn,
        user,
        load_id=load_id,
        driver_id=driver_id,
        truck_id=truck_id,
        doc_type=doc_type,
        unlinked=unlinked,
        attached_to=attached_to,
        limit=limit,
        offset=offset,
    )
    return DocumentPage(items=[to_response(row, user) for row in rows], total=total)


@router.get("/{document_id}", response_model=DocumentResponse, response_model_exclude_unset=True)
async def get_document(document_id: int, user: CurrentUserDep, conn: DbConn) -> DocumentResponse:
    return to_response(await documents.get_document(conn, user, document_id), user)


@router.get("/{document_id}/file", status_code=status.HTTP_307_TEMPORARY_REDIRECT)
async def get_file(
    document_id: int, user: CurrentUserDep, conn: DbConn, s3: S3Dep, settings: SettingsDep
) -> RedirectResponse:
    """Redirect to a short-lived storage URL that shows the file inline."""
    url = await documents.file_url(conn, user, s3, settings, document_id)
    return RedirectResponse(url, headers={"Cache-Control": "no-store"})


@router.patch("/{document_id}", response_model=DocumentResponse, response_model_exclude_unset=True)
async def update_document(
    document_id: int, body: DocumentUpdate, user: CurrentUserDep, conn: DbConn
) -> DocumentResponse:
    """Rename or change the type (documents.manage)."""
    return to_response(await documents.update_document(conn, user, document_id, body), user)


@router.post(
    "/{document_id}/links", response_model=DocumentResponse, response_model_exclude_unset=True
)
async def add_link(
    document_id: int, body: LinkTarget, user: CurrentUserDep, conn: DbConn
) -> DocumentResponse:
    """Attach to a load, driver, or truck (documents.manage)."""
    return to_response(await documents.add_link(conn, user, document_id, body), user)


@router.delete(
    "/{document_id}/links/{link_id}",
    response_model=DocumentResponse,
    response_model_exclude_unset=True,
)
async def remove_link(
    document_id: int, link_id: int, user: CurrentUserDep, conn: DbConn
) -> DocumentResponse:
    """Detach (documents.manage, or the uploader for links to records they can see).
    The document itself stays."""
    return to_response(await documents.remove_link(conn, user, document_id, link_id), user)


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(document_id: int, user: CurrentUserDep, conn: DbConn) -> Response:
    """Soft delete (documents.manage, or the uploader)."""
    await documents.delete_document(conn, user, document_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{document_id}/extract",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=DocumentResponse,
    response_model_exclude_unset=True,
)
async def extract(
    document_id: int,
    user: CurrentUserDep,
    conn: DbConn,
    request: Request,
    background: BackgroundTasks,
    s3: S3Dep,
    settings: SettingsDep,
    extractor: ExtractorDep,
) -> DocumentResponse:
    """Start reading a rate confirmation (loads.create and documents.upload). Returns at
    once with `extraction.status` "processing"; poll GET /api/documents/{id} for the result.
    Calling it again retries a failed read; while a read is in progress it changes nothing.
    No extractor configured: 503 extraction_unavailable."""
    started = await extraction.request_extraction(conn, user, document_id, extractor)
    if started:
        # Runs after the response, once this request's transaction has committed.
        background.add_task(
            extraction.run_extraction,
            request.app.state.db_pool,
            s3,
            settings,
            extractor,
            document_id,
        )
    return to_response(await documents.get_document(conn, user, document_id), user)
