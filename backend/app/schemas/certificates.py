from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class CertificateIssuerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    short_name: str
    official_website: str
    verification_portal_url: str | None = None
    trusted_domains: list[str] = Field(default_factory=list)
    verification_methods: list[str] = Field(default_factory=list)
    supports_public_verification: bool
    is_synthetic_demo: bool
    notes: str = ""


class VerificationEvidenceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    source_name: str
    source_url: str | None = None
    source_type: str
    is_official: bool
    is_simulated: bool
    match_status: str
    comparison_json: dict[str, Any] = Field(default_factory=dict)
    snippet: str = ""
    retrieved_at: datetime


class CertificateVerificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    certificate_id: str
    batch_job_id: str | None = None
    verification_mode: str
    is_simulated: bool
    status: str
    classification: str
    extracted_json: dict[str, Any] = Field(default_factory=dict)
    decoded_qr_json: list[dict[str, Any]] = Field(default_factory=list)
    qr_url: str | None = None
    issuer_identification_json: dict[str, Any] = Field(default_factory=dict)
    issuer_data_json: dict[str, Any] = Field(default_factory=dict)
    field_comparison_json: list[dict[str, Any]] = Field(default_factory=list)
    mismatches_json: list[str] = Field(default_factory=list)
    status_banner: str = ""
    sources_searched_json: list[dict[str, Any]] = Field(default_factory=list)
    official_matches_json: list[dict[str, Any]] = Field(default_factory=list)
    supporting_evidence_json: list[str] = Field(default_factory=list)
    inconsistencies_json: list[str] = Field(default_factory=list)
    risk_indicators_json: list[dict[str, Any]] = Field(default_factory=list)
    verified_facts_json: list[str] = Field(default_factory=list)
    ai_interpretation: str = ""
    explanation: str = ""
    recommended_action: str = ""
    error_message: str | None = None
    analyzed_at: datetime
    evidence: list[VerificationEvidenceOut] = Field(default_factory=list)


class FacultyDecisionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    faculty_id: str
    faculty_name: str
    decision: str
    comment: str
    ai_classification_at_decision: str | None = None
    created_at: datetime


class CertificateAuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    certificate_id: str | None = None
    actor_id: str | None = None
    actor_role: str | None = None
    action: str
    detail: str
    metadata_json: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class StudentCertificateOut(BaseModel):
    id: str
    student_id: str
    student_name: str
    student_roll_number: str | None = None
    title: str
    certificate_number: str | None = None
    issuing_organization: str | None = None
    issuer_id: str | None = None
    course_name: str | None = None
    issue_date: str | None = None
    expiry_date: str | None = None
    verification_url: str | None = None
    qr_verification_url: str | None = None
    resubmitted_from_id: str | None = None
    attempt_number: int = 1
    original_filename: str
    content_type: str
    file_size_bytes: int
    sha256_hash: str
    ai_status: str
    ai_classification: str | None = None
    faculty_status: str
    faculty_feedback: str | None = None
    reviewed_by: str | None = None
    reviewed_at: datetime | None = None
    is_demo_seed: bool
    demo_scenario: str | None = None
    created_at: datetime
    updated_at: datetime
    risk_count: int = 0
    risk_high_count: int = 0
    mismatch_count: int = 0
    mismatches_preview: list[str] = Field(default_factory=list)
    status_banner: str = ""
    is_simulated: bool = True
    preview_url: str


class CertificateDetailOut(StudentCertificateOut):
    issuer: CertificateIssuerOut | None = None
    latest_verification: CertificateVerificationOut | None = None
    verification_history: list[CertificateVerificationOut] = Field(default_factory=list)
    decisions: list[FacultyDecisionOut] = Field(default_factory=list)
    audit_logs: list[CertificateAuditLogOut] = Field(default_factory=list)


class StudentCertificateStatsOut(BaseModel):
    verification_mode: str
    is_demo_mode: bool
    total: int
    pending_ai: int
    ai_completed: int
    approved: int
    rejected: int
    info_requested: int


class StudentCertificatesListOut(BaseModel):
    stats: StudentCertificateStatsOut
    items: list[StudentCertificateOut]


class FacultyCertificateStatsOut(BaseModel):
    verification_mode: str
    is_demo_mode: bool
    total_submitted: int
    ai_completed: int
    ai_pending: int
    ai_failed: int
    verified: int
    officially_verified: int = 0
    suspected_fraud: int = 0
    manual_review_required: int = 0
    pending_verification: int = 0
    likely_valid: int
    manual_review: int
    suspicious: int
    unverifiable: int
    pending_faculty_review: int
    approved: int
    rejected: int
    info_requested: int


class BatchVerifyRequest(BaseModel):
    certificate_ids: list[str] = Field(min_length=1, max_length=100)


class BatchJobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    verification_mode: str
    status: str
    total_count: int
    processed_count: int
    success_count: int
    failure_count: int
    certificate_ids_json: list[str] = Field(default_factory=list)
    results_json: list[dict[str, Any]] = Field(default_factory=list)
    started_at: datetime | None = None
    completed_at: datetime | None = None
    created_at: datetime


class FacultyDecisionRequest(BaseModel):
    comment: str = Field(default="", max_length=1000)


class RequiredCommentDecisionRequest(BaseModel):
    comment: str = Field(min_length=5, max_length=1000)


class UploadBatchItemOut(BaseModel):
    filename: str
    status: Literal["uploaded", "duplicate", "error"]
    certificate: StudentCertificateOut | None = None
    detail: str | None = None


class CertificateUploadResponseOut(BaseModel):
    uploaded_count: int
    error_count: int
    items: list[UploadBatchItemOut]
