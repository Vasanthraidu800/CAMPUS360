from __future__ import annotations

from datetime import datetime, timezone
import enum
import uuid

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _uuid_str() -> str:
    return str(uuid.uuid4())


class CertificateClassification(str, enum.Enum):
    VERIFIED = "VERIFIED"
    SUSPECTED_FRAUD = "SUSPECTED_FRAUD"
    MANUAL_REVIEW = "MANUAL_REVIEW"
    PENDING = "PENDING"
    # Legacy aliases preserved for backward compatibility with earlier records
    LIKELY_VALID = "LIKELY_VALID"
    SUSPICIOUS = "SUSPICIOUS"
    UNVERIFIABLE = "UNVERIFIABLE"


class CertificateAIStatus(str, enum.Enum):
    pending = "pending"
    processing = "processing"
    completed = "completed"
    failed = "failed"


class FacultyReviewStatus(str, enum.Enum):
    pending = "pending"
    approved = "approved"
    rejected = "rejected"
    info_requested = "info_requested"
    manual_verification = "manual_verification"


class CertificateIssuer(Base):
    """Trusted / registered certificate issuers (synthetic demo issuers flagged explicitly)."""

    __tablename__ = "certificate_issuers"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(180), nullable=False, index=True)
    short_name: Mapped[str] = mapped_column(String(64), nullable=False)
    official_website: Mapped[str] = mapped_column(String(255), nullable=False)
    verification_portal_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    trusted_domains: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    verification_methods: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    supports_public_verification: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_synthetic_demo: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)


class StudentCertificate(Base):
    """Uploaded student certificate record with file integrity hash and review state."""

    __tablename__ = "student_certificates"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    student_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False, index=True)
    student_name: Mapped[str] = mapped_column(String(140), nullable=False, index=True)
    student_roll_number: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)

    title: Mapped[str] = mapped_column(String(220), nullable=False)
    certificate_number: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    issuing_organization: Mapped[str | None] = mapped_column(String(180), nullable=True, index=True)
    issuer_id: Mapped[str | None] = mapped_column(
        String(80), ForeignKey("certificate_issuers.id"), nullable=True, index=True
    )
    course_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    issue_date: Mapped[str | None] = mapped_column(String(32), nullable=True)
    expiry_date: Mapped[str | None] = mapped_column(String(32), nullable=True)
    verification_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    qr_verification_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    resubmitted_from_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    attempt_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(120), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    sha256_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)

    ai_status: Mapped[CertificateAIStatus] = mapped_column(
        Enum(CertificateAIStatus, native_enum=False),
        default=CertificateAIStatus.pending,
        nullable=False,
        index=True,
    )
    ai_classification: Mapped[CertificateClassification | None] = mapped_column(
        Enum(CertificateClassification, native_enum=False),
        nullable=True,
        index=True,
    )
    faculty_status: Mapped[FacultyReviewStatus] = mapped_column(
        Enum(FacultyReviewStatus, native_enum=False),
        default=FacultyReviewStatus.pending,
        nullable=False,
        index=True,
    )
    faculty_feedback: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(String(36), ForeignKey("users.id"), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    is_demo_seed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    demo_scenario: Mapped[str | None] = mapped_column(String(64), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )

    issuer: Mapped[CertificateIssuer | None] = relationship("CertificateIssuer", lazy="joined")


class CertificateBatchJob(Base):
    """Tracks asynchronous bulk AI certificate verification jobs."""

    __tablename__ = "certificate_batch_jobs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    initiated_by: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False, index=True)
    verification_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="mock")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="queued", index=True)
    total_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    processed_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    success_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    failure_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    certificate_ids_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    results_json: Mapped[list[dict]] = mapped_column(JSON, nullable=False, default=list)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)


class CertificateVerification(Base):
    """Structured AI verification report produced for a single certificate run."""

    __tablename__ = "certificate_verifications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    certificate_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("student_certificates.id", ondelete="CASCADE"), nullable=False, index=True
    )
    batch_job_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("certificate_batch_jobs.id"), nullable=True, index=True
    )
    verification_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="mock")
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="completed")
    classification: Mapped[CertificateClassification] = mapped_column(
        Enum(CertificateClassification, native_enum=False),
        nullable=False,
        default=CertificateClassification.MANUAL_REVIEW,
    )

    extracted_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    decoded_qr_json: Mapped[list[dict]] = mapped_column(JSON, nullable=False, default=list)
    qr_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    issuer_identification_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    issuer_data_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    field_comparison_json: Mapped[list[dict]] = mapped_column(JSON, nullable=False, default=list)
    mismatches_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    status_banner: Mapped[str] = mapped_column(Text, nullable=False, default="")
    sources_searched_json: Mapped[list[dict]] = mapped_column(JSON, nullable=False, default=list)
    official_matches_json: Mapped[list[dict]] = mapped_column(JSON, nullable=False, default=list)
    supporting_evidence_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    inconsistencies_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    risk_indicators_json: Mapped[list[dict]] = mapped_column(JSON, nullable=False, default=list)
    verified_facts_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)

    ai_interpretation: Mapped[str] = mapped_column(Text, nullable=False, default="")
    explanation: Mapped[str] = mapped_column(Text, nullable=False, default="")
    recommended_action: Mapped[str] = mapped_column(String(240), nullable=False, default="")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    analyzed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)


class VerificationEvidence(Base):
    """Individual source evidence items backing a verification report."""

    __tablename__ = "verification_evidence"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    verification_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("certificate_verifications.id", ondelete="CASCADE"), nullable=False, index=True
    )
    source_name: Mapped[str] = mapped_column(String(180), nullable=False)
    source_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    source_type: Mapped[str] = mapped_column(String(48), nullable=False, default="official_registry")
    is_official: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    match_status: Mapped[str] = mapped_column(String(32), nullable=False, default="unavailable")
    comparison_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    snippet: Mapped[str] = mapped_column(Text, nullable=False, default="")
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)


class FacultyCertificateDecision(Base):
    """Immutable history of faculty decisions on a student certificate."""

    __tablename__ = "faculty_certificate_decisions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    certificate_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("student_certificates.id", ondelete="CASCADE"), nullable=False, index=True
    )
    faculty_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False, index=True)
    faculty_name: Mapped[str] = mapped_column(String(140), nullable=False)
    decision: Mapped[FacultyReviewStatus] = mapped_column(
        Enum(FacultyReviewStatus, native_enum=False), nullable=False
    )
    comment: Mapped[str] = mapped_column(Text, nullable=False, default="")
    ai_classification_at_decision: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)


class CertificateAuditLog(Base):
    """Audit trail for uploads, AI runs, batch jobs, decisions, and demo resets."""

    __tablename__ = "certificate_audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    certificate_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("student_certificates.id", ondelete="CASCADE"), nullable=True, index=True
    )
    actor_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("users.id"), nullable=True, index=True)
    actor_role: Mapped[str | None] = mapped_column(String(32), nullable=True)
    action: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    detail: Mapped[str] = mapped_column(Text, nullable=False, default="")
    metadata_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
