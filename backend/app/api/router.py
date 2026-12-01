"""Top-level API router. Feature routers are registered here as they are built."""

from fastapi import APIRouter

from app.api.routes import (
    auth,
    documents,
    drivers,
    health,
    loads,
    organization,
    search,
    trucks,
)

api_router = APIRouter(prefix="/api")
api_router.include_router(auth.router, prefix="/auth")
api_router.include_router(organization.router, prefix="/organization")
api_router.include_router(trucks.router, prefix="/trucks")
api_router.include_router(drivers.router, prefix="/drivers")
api_router.include_router(loads.router, prefix="/loads")
api_router.include_router(documents.router, prefix="/documents")
api_router.include_router(search.router, prefix="/search")

root_router = APIRouter()
root_router.include_router(health.router)
