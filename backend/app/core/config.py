import logging, os, secrets
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
log=logging.getLogger("campus360.config")


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    database_url: str = "postgresql+psycopg://campus360:changeme_local_only@localhost:5432/campus360"
    jwt_secret: str = ""
    environment: str = "development"
    jwt_expire_hours: int = 12
    login_rate_limit: str = "10/minute"
    ask_rate_limit: str = "30/minute"
    write_rate_limit: str = "60/minute"
    seed_demo_data: bool = True
    gemini_api_key: str | None = None
    groq_api_key: str | None = None
    rag_abstain_threshold: float = -4.0
    llm_api_key: str | None = None
    upload_dir: str = "storage/documents"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000"

    # Google Maps Platform configuration (never hardcode keys)
    google_maps_browser_api_key: str | None = None
    google_maps_server_api_key: str | None = None
    google_maps_map_id: str | None = None
    google_maps_timeout_seconds: float = 8.0
    google_maps_cache_ttl_seconds: int = 3600
    google_maps_route_cache_ttl_seconds: int = 300
    maps_rate_limit: str = "40/minute"

    # Optional verified campus map defaults (leave unset until real coordinates are provided)
    campus_center_lat: float | None = None
    campus_center_lng: float | None = None
    campus_default_zoom: int = 17
    campus_boundary_json: str | None = None
    default_campus_gate_id: str = "main-gate"

    # AI Certificate Verification configuration
    certificate_verification_mode: str = "mock"  # "mock" | "live"
    certificate_upload_dir: str = "storage/certificates"
    certificate_max_file_bytes: int = 10 * 1024 * 1024
    certificate_verify_timeout_seconds: float = 8.0
    certificate_search_api_key: str | None = None
    certificate_search_engine_id: str | None = None
    certificate_rate_limit: str = "30/minute"

    @field_validator("jwt_secret", mode="after")
    @classmethod
    def _require_secret(cls, v: str) -> str:
        if v and not v.startswith(("changeme", "replace-with")):
            return v
        if os.getenv("ENVIRONMENT", "development").lower() == "production":
            raise ValueError("JWT_SECRET must be set in production (see .env.example)")
        log.warning("JWT_SECRET unset: using ephemeral per-process dev secret; set JWT_SECRET in .env for stable sessions")
        return secrets.token_urlsafe(48)

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
