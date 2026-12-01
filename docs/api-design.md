# Dispatch Assistant – API Design

This document records API conventions, the permission catalog, and an overview of the endpoints. The exact request and response schemas come from the code: run the backend and open `/docs` (Swagger UI) or `/openapi.json`. Those are disabled in production.

## 1. Conventions

- **Base path:** application routes live under `/api`. Health probes are at `/health` (liveness) and `/health/ready` (database and storage).
- **Same origin as the frontend:** the browser reaches the API through the frontend's origin. In development, Next.js forwards `/api/*` to FastAPI (`frontend/next.config.ts`). In production, the load balancer must route `/api/*` on the app's domain to the API and everything else to Next.js. The auth cookies are scoped to `/api` and `/api/auth`, so page requests never carry them and the Next.js server cannot see the session: authenticated pages render and fetch in the browser.
- **Format:** JSON request and response bodies. Unknown fields in request bodies are rejected.
- **Layers:** routes are thin. Services enforce authorization, data scope, and business rules. Repositories contain parameterized SQL only.
- **Transactions:** each request runs in one database transaction. It commits when the handler succeeds and rolls back on any error, and the commit finishes before the response is sent.
- **Tenant isolation:** every query on organization-owned data filters by the caller's `organization_id`. A record in another organization returns `404`, not `403`, so callers cannot probe for other organizations' data.

### 1.1 Errors

Every error uses one shape:

```json
{ "error": { "code": "invalid_join_code", "message": "The join code is not valid." } }
```

Validation errors (`422`) also include `details`, a list of `{loc, msg, type}`.

| Status | Meaning | Example codes |
|---|---|---|
| 400 | Request is well-formed but not acceptable | `invalid_join_code`, `invalid_current_password`, `driver_not_linkable`, `truck_not_assignable`, `driver_not_assignable`, `driver_inactive`, `assignment_required`, `upload_invalid`, `upload_not_found`, `link_not_allowed`, `document_not_found`, `broker_name_required`, `extraction_not_supported` |
| 401 | Not authenticated, or session invalid | `not_authenticated`, `invalid_credentials`, `session_expired`, `session_revoked` |
| 403 | Authenticated but not allowed | `forbidden`, `account_pending`, `account_inactive`, `csrf_origin_rejected` |
| 404 | Not found, or outside the caller's organization | `not_found` |
| 409 | Conflicts with existing data | `email_taken`, `usdot_taken`, `unit_number_taken`, `truck_has_active_loads`, `driver_has_active_loads`, `invalid_status_transition`, `load_not_deletable`, `broker_identifier_conflict`, `upload_already_saved`, `link_exists` |
| 422 | Request validation failed | `validation_error` |
| 503 | A configured service is not available | `extraction_unavailable` |

## 2. Authentication

JWT access tokens with rotating refresh tokens, both in httpOnly cookies. The frontend never reads them; the browser sends them automatically. Frontend requests must use `credentials: "include"`.

| Cookie | Contents | Lifetime | Path | SameSite |
|---|---|---|---|---|
| `access_token` | JWT (HS256), claims `sub`, `typ`, `iat`, `exp` | 15 minutes | `/api` | Lax |
| `refresh_token` | Random opaque token; only its SHA-256 hash is stored | 30 days, reset on each refresh | `/api/auth` | Strict |

Both cookies are `HttpOnly`, and `Secure` outside local development (`COOKIE_SECURE`).

- **Per-request user check:** the access token identifies the user only. Every request loads the user, their roles, and their status from the database, so deactivation and role changes take effect immediately.
- **Refresh:** when the API returns `401`, the frontend calls `POST /api/auth/refresh` once and retries the request. Concurrent `401`s wait for the same refresh (`frontend/src/lib/api/client.ts`), because a second refresh would reuse a rotated token and revoke every session. If refresh also fails, or the account turns out to be deactivated, the frontend sends the user to the login page.
- **Rotation:** each refresh revokes the presented token and issues a new pair. Presenting an already-revoked token revokes all of the user's sessions, because the token may have been stolen.
- **CSRF:** besides SameSite cookies, `POST`, `PUT`, `PATCH`, and `DELETE` requests carrying an `Origin` header that is not in `CORS_ORIGINS` are rejected with `403 csrf_origin_rejected`.
- **Login:** a wrong password and an unknown email return the same `401 invalid_credentials`, and take the same time.

## 3. Permissions

Permissions are defined in code (`backend/app/core/permissions.py`), and routes check permissions rather than role names. A user with several roles receives the union of their permissions.

| Permission | Dispatcher | Driver | Allows |
|---|:-:|:-:|---|
| `organization.manage` | ✓ | | View and regenerate the organization's join code |
| `members.manage` | ✓ | | List, approve, and reject driver join requests |
| `trucks.manage` | ✓ | | List, create, update, deactivate, and reactivate trucks |
| `drivers.manage` | ✓ | | List, create, update, deactivate, and reactivate driver records |
| `loads.view_all` | ✓ | | See every load in the organization, including rates. Without it, a user sees only loads assigned to their own driver record, and responses omit `rate` and internal `notes` |
| `loads.create` | ✓ | | Create loads |
| `loads.update` | ✓ | | Edit loads and change their status |
| `loads.assign` | ✓ | | Set or change a load's driver and truck |
| `loads.delete` | ✓ | | Hard-delete loads entered by mistake |
| `documents.view_all` | ✓ | | See every document in the organization. Without it, a user sees documents they uploaded and documents shared with them (linked to their own driver record), never rate confirmations, and cannot upload rate confirmations (`403`). Being assigned to a load or truck grants nothing |
| `documents.upload` | ✓ | ✓ | Upload documents. Drivers attach them only to loads assigned to them and to their own driver record, and can detach and delete their own uploads |
| `documents.manage` | ✓ | | Rename, change type, attach and detach, and delete any document |

Some endpoints are limited by data scope instead of a permission. For example, `GET /api/drivers/me` returns the caller's own driver record to any authenticated user who has one, and `GET /api/loads` returns a driver's own loads.

Later features add their own permissions here, such as `loads.create` and `documents.upload`.

## 4. Endpoints

### 4.1 Auth (`/api/auth`)

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/register` | Public | `account_type` is `dispatcher`, `driver`, or `both`. **Dispatcher or both:** send `organization {name, usdot_number, mc_number?}`; creates the organization and logs in (`201`, cookies set). "Both" also creates the user's own driver record. **Driver:** send `join_code`; creates a pending account (`201 {status: "pending"}`, no cookies). |
| POST | `/login` | Public | Sets cookies and returns the current user. Pending accounts get `403 account_pending`. |
| POST | `/refresh` | Refresh cookie | Rotates tokens and sets new cookies (`204`). |
| POST | `/logout` | Refresh cookie | Revokes the current session and clears cookies (`204`). |
| POST | `/logout-all` | Authenticated | Revokes every session of the user (`204`). |
| GET | `/me` | Authenticated | Returns the user, their organization, roles, and permissions. |
| PATCH | `/me` | Authenticated | `{full_name}`: renames your own account and returns the user. A linked driver record keeps its own name, which the dispatcher manages. |
| POST | `/password` | Authenticated | `{current_password, new_password}` (new: 12–128 characters). A wrong current password returns `400 invalid_current_password` (not 401, which the frontend treats as an expired session). Revokes every session, then sets new cookies for this one (`204`): other devices are signed out, while their access tokens stay valid until they expire (15 minutes). |

### 4.2 Organization (`/api/organization`)

| Method | Path | Permission | Description |
|---|---|---|---|
| GET | `/join-code` | `organization.manage` | Returns the join code. The frontend builds the invite link, such as `/join?code=K7P4QX9M`. |
| POST | `/join-code/regenerate` | `organization.manage` | Issues a new code; the old code and its links stop working. |
| GET | `/join-requests` | `members.manage` | Lists the organization's pending driver accounts. |
| POST | `/join-requests/{user_id}/approve` | `members.manage` | Optional body `{driver_id}` links an existing active, unlinked driver record. Without it, a new driver record is created. Activates the account. |
| POST | `/join-requests/{user_id}/reject` | `members.manage` | Deletes the pending account, which frees the email (`204`). |

### 4.3 Trucks (`/api/trucks`)

All endpoints require `trucks.manage`. Trucks are deactivated, never deleted.

| Method | Path | Description |
|---|---|---|
| GET | `` | Lists trucks ordered by unit number. `?status=active` (default), `inactive`, or `all`. |
| POST | `` | Creates a truck (`201`). `unit_number` is required; `vin`, `plate`, and `equipment_type` are optional. A unit number already used in the organization, even by an inactive truck, returns `409 unit_number_taken`. |
| GET | `/{truck_id}` | Returns one truck. |
| PATCH | `/{truck_id}` | Partial update. Omitted fields are unchanged, and `null` clears `vin`, `plate`, or `equipment_type`. |
| POST | `/{truck_id}/deactivate` | Hides the truck from assignment and clears it as any driver's current truck. A truck on a `booked`, `dispatched`, or `in_transit` load returns `409 truck_has_active_loads`. Idempotent. |
| POST | `/{truck_id}/reactivate` | Makes the truck assignable again. Idempotent. |

- `vin` is uppercased and must be 17 characters without `I`, `O`, or `Q`. It is not unique.
- `equipment_type` is one of `dry_van`, `reefer`, `flatbed`, `step_deck`, `power_only`, `box_truck`, `hotshot`, `other`.

### 4.4 Drivers (`/api/drivers`)

Drivers are deactivated, never deleted. A driver record is linked to a user account only by approving a join request (§4.2).

| Method | Path | Permission | Description |
|---|---|---|---|
| GET | `/me` | Authenticated | The caller's own driver record, with their current truck. `404` if no driver record is linked to the account. |
| GET | `` | `drivers.manage` | Lists drivers ordered by name. `?status=active` (default), `inactive`, or `all`. |
| POST | `` | `drivers.manage` | Creates a driver record without a user account (`201`). `full_name` is required; `phone`, `cdl_number`, and `current_truck_id` are optional. |
| GET | `/{driver_id}` | `drivers.manage` | Returns one driver. |
| PATCH | `/{driver_id}` | `drivers.manage` | Partial update. `null` clears `phone`, `cdl_number`, or `current_truck_id`. The truck must be active and in the organization (`400 truck_not_assignable`), and an inactive driver cannot be given a truck (`400 driver_inactive`). Team drivers may share a truck. |
| POST | `/{driver_id}/deactivate` | `drivers.manage` | Hides the driver from assignment and clears their current truck. If the linked account holds only the driver role, it is deactivated too and all its sessions are revoked. A driver on a `booked`, `dispatched`, or `in_transit` load returns `409 driver_has_active_loads`. Idempotent. |
| POST | `/{driver_id}/reactivate` | `drivers.manage` | Reactivates the driver and a driver-only linked account. The person signs in again. Idempotent. |

Driver responses include `user_id` (the linked account, or `null`) and `current_truck` (`{id, unit_number}` or `null`). The join-request approval screen can offer records that are active and have `user_id = null`.

### 4.5 Loads (`/api/loads`)

| Method | Path | Permission | Description |
|---|---|---|---|
| GET | `` | Authenticated (scoped) | `{items, total}`, ordered by first pickup, newest first. Filters: `status` (repeatable), `driver_id`, `truck_id`, `load_number` (exact; used for duplicate warnings), `limit` (≤ 200, default 50), `offset`. Rows include the first pickup and last delivery. |
| POST | `` | `loads.create` (+ `loads.assign` to set a driver or truck) | Creates a `booked` load and its stops in one transaction (`201`). Optional `document_ids` (e.g. the uploaded rate confirmation) are linked to the load in the same transaction; a document the caller can't see returns `400 document_not_found`. Optional `broker {name?, mc_number?, dot_number?}` (at least one number) is matched by MC or DOT, or created, which needs `name` (`400 broker_name_required`); MC and DOT of two different brokers return `409 broker_identifier_conflict`. Without a broker, the load has none until one is added with PATCH. |
| GET | `/{load_id}` | Authenticated (scoped) | The load with its stops. A driver gets `404` for loads that are not theirs. |
| PATCH | `/{load_id}` | `loads.update` (+ `loads.assign` to change the driver or truck) | Partial update. `stops`, when present, replaces all stops. `broker: null` removes the broker. A newly assigned driver or truck must be active (`400 driver_not_assignable` / `truck_not_assignable`); a dispatched, in-transit, or delivered load cannot lose its driver or truck (`400 assignment_required`). |
| PATCH | `/{load_id}/driver-notes` | The assigned driver | `{driver_notes}` (up to 5,000 characters; `null` or empty clears). Only the driver the load is assigned to may write them (`403` otherwise, `404` outside the caller's scope); dispatchers read them. |
| POST | `/{load_id}/status` | `loads.update` | `{status}`. One step forward or back, cancel, or restore (see below). Disallowed moves return `409 invalid_status_transition`; moving to `dispatched` or later without a driver and truck returns `400 assignment_required`. Moving into an active status re-checks that the assigned driver and truck are active. |
| DELETE | `/{load_id}` | `loads.delete` | Hard delete for mistaken entries (`204`). Invoiced and paid loads return `409 load_not_deletable`. |

Status transitions:

| From | To |
|---|---|
| `booked` | `dispatched`, `cancelled` |
| `dispatched` | `in_transit`, `booked`, `cancelled` |
| `in_transit` | `delivered`, `dispatched`, `cancelled` |
| `delivered` | `invoiced`, `in_transit` |
| `invoiced` | `paid`, `delivered` |
| `paid` | `invoiced` |
| `cancelled` | `booked` |

- **Stops:** at least one pickup and one delivery, in any order (at most 20). `state` is a two-letter code. `window_start` and `window_end` are ISO 8601 timestamps with an offset; a stop with a window needs `timezone` (an IANA zone such as `America/Chicago`), which the frontend uses to enter and show facility-local times.
- **Rate** is a decimal string (`"2450.50"`), so cents are never rounded.
- **Notes by audience:** `notes` are internal (dispatchers only; omitted for drivers like `rate`), `driver_instructions` are written by dispatchers on create and edit and read by the driver, and `driver_notes` are written by the assigned driver through `PATCH /{load_id}/driver-notes` (not part of create or edit).

### 4.6 Documents (`/api/documents`)

Files go straight from the browser to storage (S3; RustFS locally) with presigned POSTs; the API never receives file bytes from the browser.

1. `POST /uploads` with `{filename, mime_type, size_bytes, sha256}`. Accepts PDF, JPEG, and PNG up to 25 MB. Returns `{upload_token, url, fields, duplicates}`: a presigned POST that storage accepts only for exactly that size and content type (valid 15 minutes), a signed upload token (60 minutes) bound to the caller, and `duplicates`, the visible documents with the same SHA-256.
2. The browser posts `fields` and then the file (field name `file`) to `url`. The bucket's CORS rule must allow the app's origin.
3. `POST ` with `{upload_token, doc_type, title?, links[]}`. The API reads the stored object, checks its size and file signature (`%PDF-`, JPEG, PNG), computes its SHA-256, and saves the document and links in one transaction (`201`). A missing file returns `400 upload_not_found`; a mismatching file is deleted from storage and returns `400 upload_invalid`; an expired, tampered, or another user's token returns `400 upload_invalid`; a token used twice returns `409 upload_already_saved`.

| Method | Path | Permission | Description |
|---|---|---|---|
| POST | `/uploads` | `documents.upload` | Step 1. |
| POST | `` | `documents.upload` | Step 3. Each link is `{load_id}`, `{driver_id}`, or `{truck_id}`; targets the caller may not use return `400 link_not_allowed`. No links means organization-level. |
| GET | `` | Authenticated (scoped) | `{items, total}`, newest first. Filters: `load_id`, `driver_id`, `truck_id`, `doc_type`, `attached_to` (`load`, `driver`, `truck`, or `none`), `unlinked=true`, `limit`, `offset`. |
| GET | `/{id}` | Authenticated (scoped) | The document with labeled links (`"Load 48213"`, `"Unit 7"`, a driver's name) and `can_delete`. Drivers only see links to their own loads and record. |
| GET | `/{id}/file` | Authenticated (scoped) | `307` redirect to a 5-minute presigned URL that shows the file inline. Usable as an `href`, `<iframe>`, or `<img>` source. |
| PATCH | `/{id}` | `documents.manage` | `title`, `doc_type`. |
| POST | `/{id}/links` | `documents.manage` | Attach to a load, driver, or truck in the organization. Already attached: `409 link_exists`. Linking to a driver shares the document with that driver (Share with driver on a load); removing the link stops sharing. |
| DELETE | `/{id}/links/{link_id}` | `documents.manage`, or the uploader | Detach; the document stays. Uploaders without `documents.manage` (drivers) can detach only links to records they can see (`404` otherwise). |
| DELETE | `/{id}` | `documents.manage`, or the uploader | Soft delete (`204`): hidden from every view, duplicate check, and search. The file stays in storage. |
| POST | `/{id}/extract` | `loads.create` + `documents.upload` | Start reading a rate confirmation in the background (`202`); poll `GET /{id}`. Calling it again retries a failed read and does nothing while a read is in progress. Other document types: `400 extraction_not_supported`. No OpenAI key configured: `503 extraction_unavailable`. |

**Extraction results:** rate confirmation responses include `extraction {status, error, fields, flags}` for users with `loads.view_all` only, since `fields` contains the rate. `status` is `not_started`, `processing`, `processed`, or `failed` (a read still processing after 5 minutes reports `failed` and can be retried). `fields` has the New load form's shape with facility-local times (`"2026-12-01T08:00"`); `flags` is a list of `{field, reason}` with `reason` `missing`, `uncertain`, or `invalid`, and `field` such as `rate` or `stops.0.window_start`. Reading never creates a load (FR-4).

**Indexing for search:** after `POST ` saves a document, its text is indexed in the background (see 4.7); the response does not wait for it.

### 4.7 Search (`/api/search`)

| Method | Path | Permission | Description |
|---|---|---|---|
| GET | `?q=&limit=` | Authenticated (scoped) | Loads, drivers, trucks, and documents at once (FR-5). `q` is 1–200 characters (up to 8 words are used); `limit` (1–20, default 5) applies per group. Returns `{query, semantic, loads, drivers, trucks, documents}`, each group `{items, has_more}`, best first. |

- **Records** match when every word of `q` appears in them, case-insensitively and as part of a word (`482` finds load `L-4821`). Loads: load number, broker name, MC, and DOT, broker contact, commodity, internal notes (only for users with `loads.view_all`), driver instructions, driver notes, equipment, status, stops (facility, address, city, state, ZIP, reference), driver, and truck; exact load numbers first, then ones ending and starting with `q`. Drivers: name, phone (with or without punctuation), CDL number, and truck. Trucks: unit number, VIN, plate, equipment, and current drivers.
- **Documents** are ranked by reciprocal rank fusion of three lists: title, file name, and type (every word); full-text search of the document's text (every word in a passage or the title, English stemming, so `received` finds `receiver`); and similarity of meaning (embeddings, cosine similarity at least `SEARCH_MIN_SIMILARITY`, default 0.3). Each hit has `matched` (`title`, `text`, `meaning`), the passage's `page_number`, and `snippet`, a list of `{text, match}` segments with the matched words marked.
- **Scope:** loads and documents follow the caller's data scope before ranking; drivers and trucks are searched only with `drivers.manage` and `trucks.manage` (otherwise their groups are empty). Rates are never searched or returned.
- **Without an embedding provider** (no `OPENAI_API_KEY`), `semantic` is `false` and documents match by title and words only. If the query embedding fails or takes over 5 seconds, that request falls back the same way.

**Indexing:** after each upload, the document's text is read (pypdf for text PDFs; scans and photos are transcribed by the OpenAI API), split into passages, and embedded in the background. See `services/search_index.py` and `search/text.py`.

## 5. Deferred

- Rate limiting for `register`, `login`, `refresh`, and `password` (for example AWS WAF or middleware).
- Email verification and password reset.
- Personal single-use invitations.
- Periodic cleanup of expired and revoked refresh tokens.
- Cleanup of files uploaded to storage but never saved as documents (abandoned uploads), e.g. with a storage lifecycle rule.
- Restoring soft-deleted documents.
- A queue for indexing documents (it runs as a background task in the API process; documents left `pending` by a restart are picked up by `scripts.index_documents`).
- Pagination of search results beyond 20 per group.
- Scan detection per page: a PDF is judged as a whole, so a packet with a typed page and several scanned pages counts as text, and the scanned pages are not transcribed. Deciding per page (pypdf text where present, transcription for the rest) would fix it.
- A grace period for refreshes from several tabs at once, if reuse detection logs users out in practice.
