from datetime import date, datetime, timezone
import enum
import uuid

from sqlalchemy import Boolean, Date, DateTime, Enum, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


class DocumentStatus(str, enum.Enum):
    approved = "approved"
    pending = "pending"


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _uuid_str() -> str:
    return str(uuid.uuid4())


class Office(Base):
    __tablename__ = "offices"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    building: Mapped[str] = mapped_column(String(120), nullable=False)
    floor: Mapped[str] = mapped_column(String(40), nullable=False)
    room: Mapped[str] = mapped_column(String(40), nullable=False)
    timings: Mapped[str] = mapped_column(String(120), nullable=False)
    contact_name: Mapped[str] = mapped_column(String(120), nullable=False)
    contact_phone: Mapped[str] = mapped_column(String(40), nullable=False)
    contact_email: Mapped[str] = mapped_column(String(255), nullable=False)


class Service(Base):
    __tablename__ = "services"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    required_documents: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    procedure_steps: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    fee: Mapped[str] = mapped_column(String(80), nullable=False)
    processing_time: Mapped[str] = mapped_column(String(80), nullable=False)
    office_id: Mapped[str] = mapped_column(String(80), ForeignKey("offices.id"), nullable=False, index=True)

    office: Mapped[Office] = relationship("Office", lazy="joined")


class Document(Base):
    __tablename__ = "documents"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    title: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    source: Mapped[str] = mapped_column(String(160), nullable=False)
    doc_date: Mapped[date] = mapped_column(Date, nullable=False)
    office_id: Mapped[str | None] = mapped_column(String(80), ForeignKey("offices.id"), nullable=True, index=True)
    course_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("courses.id"), nullable=True, index=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    target: Mapped[str] = mapped_column(String(80), nullable=False, default="all")
    original_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    content_type: Mapped[str | None] = mapped_column(String(120), nullable=True)
    file_path: Mapped[str | None] = mapped_column(String(255), nullable=True)
    content_text: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[DocumentStatus] = mapped_column(
        Enum(DocumentStatus, native_enum=False), default=DocumentStatus.approved, nullable=False
    )
    created_by: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)


class DocumentChunk(Base):
    __tablename__ = "document_chunks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    document_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    chunk_index: Mapped[int] = mapped_column(Integer, nullable=False)
    heading: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    content: Mapped[str] = mapped_column(Text, nullable=False)
    embedding_id: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)


class CampusLocation(Base):
    """Outdoor/indoor campus locations supporting Google Maps and hybrid routing."""

    __tablename__ = "campus_locations"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    location_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    building_id: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    building_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    floor_number: Mapped[str | None] = mapped_column(String(40), nullable=True)
    room_number: Mapped[str | None] = mapped_column(String(40), nullable=True)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    entrance_info: Mapped[str | None] = mapped_column(Text, nullable=True)
    entrance_node_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    indoor_node_id: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    office_id: Mapped[str | None] = mapped_column(String(80), ForeignKey("offices.id"), nullable=True, index=True)
    place_id: Mapped[str | None] = mapped_column(String(160), nullable=True)
    is_public: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_entrance: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )


class MapApiCache(Base):
    """Durable cache for Google Geocoding, Places, and Routes API responses."""

    __tablename__ = "map_api_cache"

    cache_key: Mapped[str] = mapped_column(String(128), primary_key=True)
    namespace: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
