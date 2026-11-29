# Dispatch Assistant – API Design

This document records API conventions, the permission catalog, and an overview of the endpoints. The exact request and response schemas come from the code: run the backend and open `/docs` (Swagger UI) or `/openapi.json`. Those are disabled in production.

## 1. Conventions

- **Base path:** application routes live under `/api`. Health probes are at `/health` (liveness) and `/health/ready` (database and storage).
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
| 400 | Request is well-formed but not acceptable | `invalid_join_code`, `driver_not_linkable` |
| 401 | Not authenticated, or session invalid | `not_authenticated`, `invalid_credentials`, `session_expired`, `session_revoked` |
| 403 | Authenticated but not allowed | `forbidden`, `account_pending`, `account_inactive`, `csrf_origin_rejected` |
| 404 | Not found, or outside the caller's organization | `not_found` |
| 409 | Conflicts with existing data | `email_taken`, `usdot_taken` |
| 422 | Request validation failed | `validation_error` |

## 2. Authentication

JWT access tokens with rotating refresh tokens, both in httpOnly cookies. The frontend never reads them; the browser sends them automatically. Frontend requests must use `credentials: "include"`.

| Cookie | Contents | Lifetime | Path | SameSite |
|---|---|---|---|---|
| `access_token` | JWT (HS256), claims `sub`, `typ`, `iat`, `exp` | 15 minutes | `/api` | Lax |
| `refresh_token` | Random opaque token; only its SHA-256 hash is stored | 30 days, reset on each refresh | `/api/auth` | Strict |

Both cookies are `HttpOnly`, and `Secure` outside local development (`COOKIE_SECURE`).

- **Per-request user check:** the access token identifies the user only. Every request loads the user, their roles, and their status from the database, so deactivation and role changes take effect immediately.
- **Refresh:** when the API returns `401`, the frontend calls `POST /api/auth/refresh` once and retries the request. If refresh also fails, it sends the user to the login page.
- **Rotation:** each refresh revokes the presented token and issues a new pair. Presenting an already-revoked token revokes all of the user's sessions, because the token may have been stolen.
- **CSRF:** besides SameSite cookies, `POST`, `PUT`, `PATCH`, and `DELETE` requests carrying an `Origin` header that is not in `CORS_ORIGINS` are rejected with `403 csrf_origin_rejected`.
- **Login:** a wrong password and an unknown email return the same `401 invalid_credentials`, and take the same time.

## 3. Permissions

Permissions are defined in code (`backend/app/core/permissions.py`), and routes check permissions rather than role names. A user with several roles receives the union of their permissions.

| Permission | Dispatcher | Driver | Allows |
|---|:-:|:-:|---|
| `organization.manage` | ✓ | | View and regenerate the organization's join code |
| `members.manage` | ✓ | | List, approve, and reject driver join requests |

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

### 4.2 Organization (`/api/organization`)

| Method | Path | Permission | Description |
|---|---|---|---|
| GET | `/join-code` | `organization.manage` | Returns the join code. The frontend builds the invite link, such as `/join?code=K7P4QX9M`. |
| POST | `/join-code/regenerate` | `organization.manage` | Issues a new code; the old code and its links stop working. |
| GET | `/join-requests` | `members.manage` | Lists the organization's pending driver accounts. |
| POST | `/join-requests/{user_id}/approve` | `members.manage` | Optional body `{driver_id}` links an existing active, unlinked driver record. Without it, a new driver record is created. Activates the account. |
| POST | `/join-requests/{user_id}/reject` | `members.manage` | Deletes the pending account, which frees the email (`204`). |

## 5. Deferred

- Rate limiting for `register`, `login`, and `refresh` (for example AWS WAF or middleware).
- Email verification and password reset.
- Personal single-use invitations.
- Periodic cleanup of expired and revoked refresh tokens.
- A grace period for refreshes from several tabs at once, if reuse detection logs users out in practice.
