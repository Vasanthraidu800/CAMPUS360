from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    database_url: str = "postgresql+psycopg://campus360:changeme_local_only@localhost:5432/campus360"
    jwt_secret: str = "changeme_dev_secret_key"
    jwt_expire_hours: int = 12
    login_rate_limit: str = "10/minute"
    ask_rate_limit: str = "30/minute"
    seed_demo_data: bool = True
    gemini_api_key: str | None = None
    groq_api_key: str | None = None
    rag_abstain_threshold: float = -4.0
    llm_api_key: str | None = None
    upload_dir: str = "storage/documents"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
