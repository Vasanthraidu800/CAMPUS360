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

    @field_validator("jwt_secret", mode="after")
    @classmethod
    def _require_secret(cls, v: str) -> str:
        if v and v != "changeme_dev_secret_key":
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
