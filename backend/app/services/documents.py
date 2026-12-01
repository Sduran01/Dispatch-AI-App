"""Documents: uploads through presigned S3 POSTs, links, and soft deletion.

Upload flow:
1. start_upload validates the type and size, returns a presigned POST that only
   accepts exactly that file size and content type, and a signed upload token.
2. The browser uploads the file directly to storage.
3. finalize_upload reads the stored object, verifies its size and file signature,
   computes its SHA-256, and records the document and its links in one transaction.

Data scope: users with documents.view_all see every document in the organization.
Others (drivers) see documents they uploaded and documents shared with them, that is
linked to their own driver record, but never rate confirmations, which they also
cannot upload (see repositories/documents.py VISIBLE). Users with documents.manage
may link documents to any load, driver, or truck in the organization; others only to
their own loads and driver record.
"""

import hashlib
import uuid
from datetime import timedelta
from typing import Any

from botocore.client import BaseClient
from botocore.exceptions import ClientError
from fastapi.concurrency import run_in_threadpool
from psycopg import AsyncConnection
from psycopg.errors import UniqueViolation

from app.core import security
from app.core.config import Settings
from app.core.errors import BadRequestError, ConflictError, ForbiddenError, NotFoundError
from app.core.permissions import DISPATCHER_ONLY_DOC_TYPES, Permission
from app.repositories import documents, drivers, loads, trucks
from app.schemas.documents import (
    MAX_UPLOAD_BYTES,
    DocumentCreate,
    DocumentUpdate,
    LinkTarget,
    UploadRequest,
)
from app.services.auth import CurrentUser

Row = dict[str, Any]

PRESIGNED_UPLOAD_TTL = timedelta(minutes=15)
UPLOAD_TOKEN_TTL = timedelta(minutes=60)  # Finalizing may happen a while after uploading.
PRESIGNED_DOWNLOAD_SECONDS = 300
MAX_FILE_BYTES = MAX_UPLOAD_BYTES

# Leading bytes ("magic numbers") of each accepted file type.
_SIGNATURES = {
    "application/pdf": (b"%PDF-",),
    "image/jpeg": (b"\xff\xd8\xff",),
    "image/png": (b"\x89PNG\r\n\x1a\n",),
}


def _require(actor: CurrentUser, permission: Permission) -> None:
    if permission not in actor.permissions:
        raise ForbiddenError("You do not have permission to perform this action.")


def scope_user(actor: CurrentUser) -> int | None:
    return None if Permission.DOCUMENTS_VIEW_ALL in actor.permissions else actor.id


def can_delete(actor: CurrentUser, document: Row) -> bool:
    """documents.manage, or the uploader. Also governs detaching: uploaders (drivers
    included) may detach their own uploads from records they can see."""
    if Permission.DOCUMENTS_MANAGE in actor.permissions:
        return True
    return Permission.DOCUMENTS_UPLOAD in actor.permissions and document["uploaded_by"] == actor.id


def _label(link: Row) -> str:
    if link["load_id"] is not None:
        return f"Load {link['load_number']}"
    if link["driver_id"] is not None:
        return link["driver_name"]
    return f"Unit {link['unit_number']}"


async def with_links(conn: AsyncConnection, actor: CurrentUser, rows: list[Row]) -> list[Row]:
    if not rows:
        return []
    links = await documents.links_for(
        conn, actor.organization_id, [row["id"] for row in rows], scope_user(actor)
    )
    by_document: dict[int, list[Row]] = {}
    for link in links:
        by_document.setdefault(link["document_id"], []).append({**link, "label": _label(link)})
    return [
        {**row, "links": by_document.get(row["id"], []), "can_delete": can_delete(actor, row)}
        for row in rows
    ]


async def _visible(conn: AsyncConnection, actor: CurrentUser, document_id: int) -> Row:
    row = await documents.get(conn, actor.organization_id, document_id, scope_user(actor))
    if row is None:
        raise NotFoundError("Document not found.")
    return row


async def _check_target(conn: AsyncConnection, actor: CurrentUser, target: LinkTarget) -> None:
    """Require that the caller may attach documents to the target record."""
    org = actor.organization_id
    full = Permission.DOCUMENTS_MANAGE in actor.permissions
    if target.load_id is not None:
        ok = await loads.get(conn, org, target.load_id, None if full else actor.id) is not None
    elif target.driver_id is not None:
        if full:
            ok = await drivers.get(conn, org, target.driver_id) is not None
        else:
            ok = await documents.own_driver_id(conn, org, actor.id) == target.driver_id
    else:
        ok = full and await trucks.get(conn, org, target.truck_id) is not None
    if not ok:
        raise BadRequestError("You can't attach documents to that record.", code="link_not_allowed")


async def _add_link(
    conn: AsyncConnection, actor: CurrentUser, document_id: int, target: LinkTarget
) -> bool:
    """Insert a link; False if it already exists."""
    try:
        async with conn.transaction():  # Savepoint: a duplicate link must not abort the request.
            await documents.add_link(
                conn, actor.organization_id, document_id, **target.model_dump()
            )
        return True
    except UniqueViolation:
        return False


# --- Upload --------------------------------------------------------------------------


async def start_upload(
    conn: AsyncConnection,
    actor: CurrentUser,
    s3: BaseClient,
    settings: Settings,
    data: UploadRequest,
) -> dict[str, Any]:
    _require(actor, Permission.DOCUMENTS_UPLOAD)
    key = f"orgs/{actor.organization_id}/documents/{uuid.uuid4()}"
    post = await run_in_threadpool(
        s3.generate_presigned_post,
        settings.s3_bucket,
        key,
        Fields={"Content-Type": data.mime_type},
        # Storage rejects any other size or type, so the declared values hold.
        Conditions=[
            {"Content-Type": data.mime_type},
            ["content-length-range", data.size_bytes, data.size_bytes],
        ],
        ExpiresIn=int(PRESIGNED_UPLOAD_TTL.total_seconds()),
    )
    token = security.create_upload_token(
        {
            "org": actor.organization_id,
            "sub": str(actor.id),
            "key": key,
            "mime": data.mime_type,
            "size": data.size_bytes,
            "name": data.filename,
        },
        settings,
        UPLOAD_TOKEN_TTL,
    )
    duplicates, _ = await documents.list_for_org(
        conn, actor.organization_id, scope_user=scope_user(actor), sha256=data.sha256, limit=5
    )
    return {
        "upload_token": token,
        "url": post["url"],
        "fields": post["fields"],
        "duplicates": await with_links(conn, actor, duplicates),
    }


def read_object(s3: BaseClient, bucket: str, key: str, max_bytes: int) -> bytes | None:
    try:
        response = s3.get_object(Bucket=bucket, Key=key)
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") in ("NoSuchKey", "404"):
            return None
        raise
    return response["Body"].read(max_bytes + 1)


async def finalize_upload(
    conn: AsyncConnection,
    actor: CurrentUser,
    s3: BaseClient,
    settings: Settings,
    data: DocumentCreate,
) -> Row:
    _require(actor, Permission.DOCUMENTS_UPLOAD)
    if (
        data.doc_type in DISPATCHER_ONLY_DOC_TYPES
        and Permission.DOCUMENTS_VIEW_ALL not in actor.permissions
    ):
        raise ForbiddenError("Only dispatchers can upload this type of document.")
    claims = security.decode_upload_token(data.upload_token, settings)
    if (
        claims is None
        or claims.get("org") != actor.organization_id
        or claims.get("sub") != str(actor.id)
    ):
        raise BadRequestError(
            "This upload expired or is not valid. Upload the file again.", code="upload_invalid"
        )
    key, mime, size = claims["key"], claims["mime"], claims["size"]
    if await documents.storage_key_exists(conn, key):
        raise ConflictError("This upload was already saved.", code="upload_already_saved")

    targets = list({target.model_dump_json(): target for target in data.links}.values())
    for target in targets:
        await _check_target(conn, actor, target)

    body = await run_in_threadpool(read_object, s3, settings.s3_bucket, key, size)
    if body is None:
        raise BadRequestError("The file was not uploaded. Try again.", code="upload_not_found")
    if len(body) != size or not body.startswith(_SIGNATURES[mime]):
        await run_in_threadpool(s3.delete_object, Bucket=settings.s3_bucket, Key=key)
        raise BadRequestError(
            "The file's contents don't match its type. Upload a PDF, JPEG, or PNG file.",
            code="upload_invalid",
        )

    document_id = await documents.create(
        conn,
        organization_id=actor.organization_id,
        uploaded_by=actor.id,
        doc_type=data.doc_type,
        title=data.title or claims["name"],
        original_filename=claims["name"],
        mime_type=mime,
        size_bytes=size,
        storage_key=key,
        sha256=hashlib.sha256(body).hexdigest(),
    )
    for target in targets:
        await _add_link(conn, actor, document_id, target)
    return await get_document(conn, actor, document_id)


# --- Read ------------------------------------------------------------------------------


async def list_documents(
    conn: AsyncConnection, actor: CurrentUser, **filters: Any
) -> tuple[list[Row], int]:
    rows, total = await documents.list_for_org(
        conn, actor.organization_id, scope_user=scope_user(actor), **filters
    )
    return await with_links(conn, actor, rows), total


async def get_document(conn: AsyncConnection, actor: CurrentUser, document_id: int) -> Row:
    (row,) = await with_links(conn, actor, [await _visible(conn, actor, document_id)])
    return row


async def file_url(
    conn: AsyncConnection, actor: CurrentUser, s3: BaseClient, settings: Settings, document_id: int
) -> str:
    """A short-lived URL that shows the file inline in the browser."""
    row = await _visible(conn, actor, document_id)
    filename = row["original_filename"].replace('"', "")
    return await run_in_threadpool(
        s3.generate_presigned_url,
        "get_object",
        Params={
            "Bucket": settings.s3_bucket,
            "Key": row["storage_key"],
            "ResponseContentType": row["mime_type"],
            "ResponseContentDisposition": f'inline; filename="{filename}"',
        },
        ExpiresIn=PRESIGNED_DOWNLOAD_SECONDS,
    )


# --- Manage ----------------------------------------------------------------------------


async def update_document(
    conn: AsyncConnection, actor: CurrentUser, document_id: int, data: DocumentUpdate
) -> Row:
    _require(actor, Permission.DOCUMENTS_MANAGE)
    await _visible(conn, actor, document_id)
    fields = data.model_dump(exclude_unset=True)
    if fields:
        await documents.update(conn, actor.organization_id, document_id, fields)
    return await get_document(conn, actor, document_id)


async def add_link(
    conn: AsyncConnection, actor: CurrentUser, document_id: int, target: LinkTarget
) -> Row:
    _require(actor, Permission.DOCUMENTS_MANAGE)
    await _visible(conn, actor, document_id)
    await _check_target(conn, actor, target)
    if not await _add_link(conn, actor, document_id, target):
        raise ConflictError("The document is already attached there.", code="link_exists")
    return await get_document(conn, actor, document_id)


async def remove_link(
    conn: AsyncConnection, actor: CurrentUser, document_id: int, link_id: int
) -> Row:
    """Detach (documents.manage, or the uploader). In the driver data scope only links
    to the user's own loads and driver record can be removed: other links are not
    visible to them (404)."""
    document = await get_document(conn, actor, document_id)
    if not can_delete(actor, document):
        raise ForbiddenError("You can only detach documents you uploaded.")
    if not any(link["id"] == link_id for link in document["links"]):
        raise NotFoundError("Link not found.")
    await documents.delete_link(conn, actor.organization_id, document_id, link_id)
    return await get_document(conn, actor, document_id)


async def delete_document(conn: AsyncConnection, actor: CurrentUser, document_id: int) -> None:
    """Soft delete: hidden from every view and later from search; the file is kept."""
    row = await _visible(conn, actor, document_id)
    if not can_delete(actor, row):
        raise ForbiddenError("You can only delete documents you uploaded.")
    await documents.soft_delete(conn, actor.organization_id, document_id)


async def attach_to_load(
    conn: AsyncConnection, actor: CurrentUser, document_ids: list[int], load_id: int
) -> None:
    """Link documents (e.g. the rate confirmation) to a load being created."""
    for document_id in dict.fromkeys(document_ids):
        if await documents.get(conn, actor.organization_id, document_id, scope_user(actor)) is None:
            raise BadRequestError(
                f"Document {document_id} was not found.", code="document_not_found"
            )
        await _add_link(conn, actor, document_id, LinkTarget(load_id=load_id))
