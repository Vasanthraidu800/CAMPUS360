from collections.abc import Generator

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, pool_pre_ping=True, connect_args=connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _ensure_schema_columns() -> None:
    """Safely add newly introduced nullable/defaulted columns on existing DBs."""
    migrations = {
        "users": [
            ("roll_number", "VARCHAR(40)"),
            ("year", "INTEGER"),
        ],
        "documents": [
            ("course_id", "VARCHAR(64)"),
            ("description", "TEXT"),
            ("target", "VARCHAR(80) DEFAULT 'all'"),
            ("original_filename", "VARCHAR(255)"),
            ("content_type", "VARCHAR(120)"),
        ],
        "student_certificates": [
            ("qr_verification_url", "VARCHAR(500)"),
            ("resubmitted_from_id", "VARCHAR(36)"),
            ("attempt_number", "INTEGER DEFAULT 1"),
        ],
        "certificate_verifications": [
            ("decoded_qr_json", "JSON DEFAULT '[]'"),
            ("qr_url", "VARCHAR(500)"),
            ("issuer_data_json", "JSON DEFAULT '{}'"),
            ("field_comparison_json", "JSON DEFAULT '[]'"),
            ("mismatches_json", "JSON DEFAULT '[]'"),
            ("status_banner", "TEXT DEFAULT ''"),
        ],
    }
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    with engine.begin() as conn:
        for table_name, cols in migrations.items():
            if table_name not in existing_tables:
                continue
            existing_cols = {c["name"] for c in inspector.get_columns(table_name)}
            for col_name, col_type in cols:
                if col_name not in existing_cols:
                    conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_type}"))


def init_db() -> None:
    """Create tables if they do not exist and apply additive column migrations."""
    import app.models.academics  # noqa: F401
    import app.models.campus  # noqa: F401
    import app.models.certificates  # noqa: F401
    import app.models.user  # noqa: F401

    Base.metadata.create_all(bind=engine)
    _ensure_schema_columns()


def check_db_health() -> bool:
    """Ping the configured database with a lightweight SELECT 1."""
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except SQLAlchemyError:
        return False
