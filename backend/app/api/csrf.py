"""CSRF protection for cookie-authenticated requests.

Browsers attach cookies automatically, so a state-changing request from another
site could act as the user. In addition to SameSite cookies, reject unsafe
methods whose Origin header is not an allowed frontend origin. Requests without
an Origin header (non-browser clients such as curl or tests) are not affected,
because CSRF is a browser-only attack.
"""

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.errors import error_body

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


class OriginCheckMiddleware:
    def __init__(self, app: ASGIApp, allowed_origins: list[str]) -> None:
        self.app = app
        self.allowed_origins = frozenset(o.rstrip("/") for o in allowed_origins)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] not in SAFE_METHODS:
            origin = next(
                (value.decode("latin-1") for key, value in scope["headers"] if key == b"origin"),
                None,
            )
            if origin is not None and origin.rstrip("/") not in self.allowed_origins:
                response = JSONResponse(
                    status_code=403,
                    content=error_body("csrf_origin_rejected", "Request origin is not allowed."),
                )
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)
