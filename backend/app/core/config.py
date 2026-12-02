"""
Application configuration loaded from environment variables.
Uses pydantic-settings for validation and type coercion.
"""

from pydantic_settings import BaseSettings
from pydantic import field_validator
from typing import List


class Settings(BaseSettings):
    """Central application settings — all values come from environment variables."""

    # --- Application ---
    APP_ENV: str = "development"
    APP_DEBUG: bool = True
    APP_HOST: str = "0.0.0.0"
    APP_PORT: int = 8000
    APP_TITLE: str = "Smart Bus Crowd Management API"
    APP_VERSION: str = "0.1.0"

    # --- Database ---
    DATABASE_URL: str = "sqlite+aiosqlite:///./data/smart_bus.db"

    # --- Supabase (optional for local dev) ---
    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""

    # --- JWT / Auth ---
    JWT_SECRET_KEY: str = "CHANGE-ME-IN-PRODUCTION"
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 60

    # --- CORS ---
    CORS_ORIGINS: str = "http://localhost:5173,http://localhost:3000"

    # --- Device Auth ---
    DEVICE_API_KEY: str = "CHANGE-ME-DEVICE-KEY"

    # --- Occupancy Freshness (seconds) ---
    OCCUPANCY_FRESHNESS_LIVE_SECONDS: int = 30
    OCCUPANCY_FRESHNESS_DELAYED_SECONDS: int = 60
    OCCUPANCY_FRESHNESS_STALE_SECONDS: int = 180
    GATEWAY_HEARTBEAT_TIMEOUT_SECONDS: int = 60

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def is_sqlite(self) -> bool:
        return "sqlite" in self.DATABASE_URL.lower()

    model_config = {
        "env_file": ".env",
        "env_file_encoding": "utf-8",
        "case_sensitive": True,
        "extra": "ignore",
    }


settings = Settings()
