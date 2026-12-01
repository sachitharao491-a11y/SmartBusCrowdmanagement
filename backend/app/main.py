"""
FastAPI application entry point.
"""

from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.logging_config import setup_logging
from app.db.session import init_db, close_db
from app.api.routes.public import router as public_router
from app.api.routes.device import router as device_router
from app.api.routes.admin import router as admin_router, auth_router


setup_logging("DEBUG" if settings.APP_DEBUG else "INFO")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup and shutdown lifecycle."""
    # Startup
    await init_db()
    yield
    # Shutdown
    await close_db()


app = FastAPI(
    title=settings.APP_TITLE,
    version=settings.APP_VERSION,
    description=(
        "Sensor-based Smart Bus Crowd Management System API. "
        "Estimates bus occupancy using passenger counting events from sensor gateways. "
        "Occupancy data is an estimate — not official live transit information."
    ),
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    # Accept both names browsers commonly use for the local Vite server.
    # This also covers a different local Vite port during development.
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register routers
app.include_router(public_router)
app.include_router(device_router)
app.include_router(admin_router)
app.include_router(auth_router)


# ─── Health endpoints ─────────────────────────────────────────

@app.get("/health", tags=["Health"])
async def health_check():
    """Basic health check."""
    return {
        "status": "healthy",
        "version": settings.APP_VERSION,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/ready", tags=["Health"])
async def readiness_check():
    """Readiness check — verifies database connectivity."""
    from app.db.session import engine
    try:
        async with engine.connect() as conn:
            await conn.execute(select_text("SELECT 1"))
        db_status = "connected"
    except Exception:
        db_status = "unavailable"

    return {
        "status": "ready" if db_status == "connected" else "not_ready",
        "database": db_status,
        "version": settings.APP_VERSION,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


# Fix import for readiness
from sqlalchemy import text as select_text
