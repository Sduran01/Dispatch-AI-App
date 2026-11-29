"""Top-level API router. Feature routers are registered here as they are built."""

from fastapi import APIRouter

from app.api.routes import health

api_router = APIRouter(prefix="/api")

# Feature routers (auth, organizations, drivers, trucks, loads, documents, search,
# conversations) are added here, e.g.:
# api_router.include_router(auth.router, prefix="/auth")

root_router = APIRouter()
root_router.include_router(health.router)
