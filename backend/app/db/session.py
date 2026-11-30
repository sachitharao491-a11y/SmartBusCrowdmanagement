"""
Async database session management.
"""

from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine, async_sessionmaker
from app.core.config import settings
from app.db.base import Base

# Create engine — configure based on backend
connect_args = {}
database_url = settings.DATABASE_URL
if database_url.startswith("postgresql://"):
    database_url = database_url.replace("postgresql://", "postgresql+asyncpg://", 1)

if settings.is_sqlite:
    connect_args = {"check_same_thread": False}

engine_options = {
    "echo": settings.APP_DEBUG and False,
    "connect_args": connect_args,
}
if not settings.is_sqlite:
    engine_options.update({"pool_pre_ping": True, "pool_recycle": 300})

engine = create_async_engine(
    database_url,
    **engine_options,
)

async_session_factory = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def get_db() -> AsyncSession:
    """FastAPI dependency: yield an async database session."""
    async with async_session_factory() as session:
        try:
            yield session
        finally:
            await session.close()


async def init_db() -> None:
    """Create all tables (for development/testing — use Alembic in production)."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


async def close_db() -> None:
    """Dispose the engine connection pool."""
    await engine.dispose()
