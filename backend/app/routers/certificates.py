from datetime import datetime, timezone

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.core.rate_limit import limiter
from app.core.security import get_current_user, require_role
from app.models.certificates import (
    CertificateAIStatus,
    CertificateAuditLog,
    CertificateBatchJob,
    CertificateClassification,
    CertificateIssuer,
    CertificateVerification,
    FacultyCertificateDecision,
    FacultyReviewStatus,
    StudentCertificate,
    VerificationEvidence,
)
from app.models.user import User, UserRole
from app.schemas.certificates import (
    BatchJobOut,
    BatchVerifyRequest,
    CertificateAuditLogOut,
    CertificateDetailOut,
    CertificateIssuerOut,
    CertificateUploadResponseOut,
    CertificateVerificationOut,
    FacultyCertificateStatsOut,
    FacultyDecisionOut,
    FacultyDecisionRequest,
    RequiredCommentDecisionRequest,
    StudentCertificateOut,
    StudentCertificateStatsOut,
    StudentCertificatesListOut,
    UploadBatchItemOut,
    VerificationEvidenceOut,
)
from app.services.certificate_storage import (
    FileValidationError,
    compute_sha256,
    delete_certificate_file,
    resolve_certificate_file,
    save_certificate_bytes,
)
from app.services.verification_engine import (
    STATUS_BANNERS,
    run_batch_verification_job,
    verify_single_certificate,
)
from app.services.seed_certificates import reset_certificate_demo_data

router = APIRouter(tags=["certificates"])


def _cert_rate_limit() -> str:
    return settings.certificate_rate_limit


def _effective_mode() -> str:
    return "live" if (settings.certificate_verification_mode or "").strip().lower() == "live" else "mock"


def _serialize_verification(db: Session, ver: CertificateVerification) -> CertificateVerificationOut:
    ev_rows = list(
        db.scalars(
            select(VerificationEvidence)
            .where(VerificationEvidence.verification_id == ver.id)
            .order_by(VerificationEvidence.retrieved_at.asc())
        ).all()
    )
    return CertificateVerificationOut(
        id=ver.id,
        certificate_id=ver.certificate_id,
        batch_job_id=ver.batch_job_id,
        verification_mode=ver.verification_mode,
        is_simulated=ver.is_simulated,
        status=ver.status,
        classification=ver.classification.value,
        extracted_json=ver.extracted_json or {},
        decoded_qr_json=ver.decoded_qr_json or [],
        qr_url=ver.qr_url,
        issuer_identification_json=ver.issuer_identification_json or {},
        issuer_data_json=ver.issuer_data_json or {},
        field_comparison_json=ver.field_comparison_json or [],
        mismatches_json=ver.mismatches_json or [],
        status_banner=ver.status_banner or STATUS_BANNERS.get(ver.classification, ""),
        sources_searched_json=ver.sources_searched_json or [],
        official_matches_json=ver.official_matches_json or [],
        supporting_evidence_json=ver.supporting_evidence_json or [],
        inconsistencies_json=ver.inconsistencies_json or [],
        risk_indicators_json=ver.risk_indicators_json or [],
        verified_facts_json=ver.verified_facts_json or [],
        ai_interpretation=ver.ai_interpretation or "",
        explanation=ver.explanation or "",
        recommended_action=ver.recommended_action or "",
        error_message=ver.error_message,
        analyzed_at=ver.analyzed_at,
        evidence=[VerificationEvidenceOut.model_validate(e) for e in ev_rows],
    )


def _latest_verification(db: Session, cert_id: str) -> CertificateVerification | None:
    return db.scalar(
        select(CertificateVerification)
        .where(CertificateVerification.certificate_id == cert_id)
        .order_by(CertificateVerification.created_at.desc())
        .limit(1)
    )


def _to_cert_out(db: Session, cert: StudentCertificate) -> StudentCertificateOut:
    latest = _latest_verification(db, cert.id)
    risks = (latest.risk_indicators_json or []) if latest else []
    high_count = sum(1 for r in risks if isinstance(r, dict) and r.get("severity") == "high")
    mismatches = list(latest.mismatches_json or []) if latest else []
    banner = (
        latest.status_banner
        if latest and latest.status_banner
        else STATUS_BANNERS.get(
            cert.ai_classification or CertificateClassification.PENDING,
            STATUS_BANNERS[CertificateClassification.PENDING],
        )
    )
    return StudentCertificateOut(
        id=cert.id,
        student_id=cert.student_id,
        student_name=cert.student_name,
        student_roll_number=cert.student_roll_number,
        title=cert.title,
        certificate_number=cert.certificate_number,
        issuing_organization=cert.issuing_organization,
        issuer_id=cert.issuer_id,
        course_name=cert.course_name,
        issue_date=cert.issue_date,
        expiry_date=cert.expiry_date,
        verification_url=cert.verification_url,
        qr_verification_url=cert.qr_verification_url or (latest.qr_url if latest else None),
        resubmitted_from_id=cert.resubmitted_from_id,
        attempt_number=cert.attempt_number or 1,
        original_filename=cert.original_filename,
        content_type=cert.content_type,
        file_size_bytes=cert.file_size_bytes,
        sha256_hash=cert.sha256_hash,
        ai_status=cert.ai_status.value,
        ai_classification=cert.ai_classification.value if cert.ai_classification else None,
        faculty_status=cert.faculty_status.value,
        faculty_feedback=cert.faculty_feedback,
        reviewed_by=cert.reviewed_by,
        reviewed_at=cert.reviewed_at,
        is_demo_seed=cert.is_demo_seed,
        demo_scenario=cert.demo_scenario,
        created_at=cert.created_at,
        updated_at=cert.updated_at,
        risk_count=len(risks),
        risk_high_count=high_count,
        mismatch_count=len(mismatches),
        mismatches_preview=mismatches[:3],
        status_banner=banner,
        is_simulated=latest.is_simulated if latest else (_effective_mode() != "live"),
        preview_url=f"/api/certificates/{cert.id}/file",
    )


def _to_cert_detail(db: Session, cert: StudentCertificate) -> CertificateDetailOut:
    base = _to_cert_out(db, cert)
    history_rows = list(
        db.scalars(
            select(CertificateVerification)
            .where(CertificateVerification.certificate_id == cert.id)
            .order_by(CertificateVerification.created_at.desc())
        ).all()
    )
    history = [_serialize_verification(db, v) for v in history_rows]
    decisions = list(
        db.scalars(
            select(FacultyCertificateDecision)
            .where(FacultyCertificateDecision.certificate_id == cert.id)
            .order_by(FacultyCertificateDecision.created_at.desc())
        ).all()
    )
    audits = list(
        db.scalars(
            select(CertificateAuditLog)
            .where(CertificateAuditLog.certificate_id == cert.id)
            .order_by(CertificateAuditLog.created_at.desc())
        ).all()
    )
    return CertificateDetailOut(
        **base.model_dump(),
        issuer=CertificateIssuerOut.model_validate(cert.issuer) if cert.issuer else None,
        latest_verification=history[0] if history else None,
        verification_history=history,
        decisions=[FacultyDecisionOut.model_validate(d) for d in decisions],
        audit_logs=[CertificateAuditLogOut.model_validate(a) for a in audits],
    )


def _assert_can_view(user: User, cert: StudentCertificate) -> None:
    if user.role in (UserRole.faculty, UserRole.management, UserRole.admin):
        return
    if cert.student_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")


# ---------------------------------------------------------------------------
# Student & Shared Certificate Endpoints
# ---------------------------------------------------------------------------


@router.post("/api/certificates/upload", response_model=CertificateUploadResponseOut, status_code=status.HTTP_201_CREATED)
@limiter.limit(_cert_rate_limit)
async def upload_certificates(
    request: Request,
    files: list[UploadFile] = File(...),
    title: str | None = Form(default=None),
    certificate_number: str | None = Form(default=None),
    issuing_organization: str | None = Form(default=None),
    course_name: str | None = Form(default=None),
    issue_date: str | None = Form(default=None),
    expiry_date: str | None = Form(default=None),
    verification_url: str | None = Form(default=None),
    current_user: User = Depends(require_role(UserRole.student)),
    db: Session = Depends(get_db),
) -> CertificateUploadResponseOut:
    """Upload one or more PDF/JPG/PNG certificates with validation & duplicate hash protection."""
    if not files:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select at least one file.")
    if len(files) > 10:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Upload up to 10 certificates at once.")

    results: list[UploadBatchItemOut] = []
    uploaded_count = 0
    error_count = 0
    apply_meta = len(files) == 1

    for upload in files:
        fname = upload.filename or "certificate.pdf"
        try:
            raw = await upload.read(settings.certificate_max_file_bytes + 1)
            if len(raw) > settings.certificate_max_file_bytes:
                raise FileValidationError("File exceeds maximum allowed size of 10 MB.")
            digest = compute_sha256(raw)

            # Prevent exact duplicate submission by the same student
            dup = db.scalar(
                select(StudentCertificate).where(
                    StudentCertificate.student_id == current_user.id,
                    StudentCertificate.sha256_hash == digest,
                )
            )
            if dup is not None:
                error_count += 1
                results.append(
                    UploadBatchItemOut(
                        filename=fname,
                        status="duplicate",
                        detail=f"Duplicate file already submitted as '{dup.title}'.",
                    )
                )
                continue

            stored_name, safe_orig, content_type, sha_hex = save_certificate_bytes(fname, raw)
            derived_title = (
                (title or "").strip()
                if apply_meta and (title or "").strip()
                else safe_orig.rsplit(".", 1)[0].replace("_", " ").replace("-", " ").strip() or "Uploaded Certificate"
            )
            cert = StudentCertificate(
                student_id=current_user.id,
                student_name=current_user.name,
                student_roll_number=current_user.roll_number,
                title=derived_title[:220],
                certificate_number=(certificate_number or "").strip() or None if apply_meta else None,
                issuing_organization=(issuing_organization or "").strip() or None if apply_meta else None,
                course_name=(course_name or "").strip() or None if apply_meta else None,
                issue_date=(issue_date or "").strip() or None if apply_meta else None,
                expiry_date=(expiry_date or "").strip() or None if apply_meta else None,
                verification_url=(verification_url or "").strip() or None if apply_meta else None,
                original_filename=safe_orig,
                stored_filename=stored_name,
                content_type=content_type,
                file_size_bytes=len(raw),
                sha256_hash=sha_hex,
                ai_status=CertificateAIStatus.pending,
                ai_classification=CertificateClassification.PENDING,
                faculty_status=FacultyReviewStatus.pending,
                is_demo_seed=False,
            )
            db.add(cert)
            db.flush()
            db.add(
                CertificateAuditLog(
                    certificate_id=cert.id,
                    actor_id=current_user.id,
                    actor_role=current_user.role.value,
                    action="certificate_uploaded",
                    detail=f"Student uploaded '{cert.title}' ({safe_orig}, {len(raw)} bytes).",
                    metadata_json={"sha256": sha_hex, "content_type": content_type},
                )
            )
            db.commit()
            db.refresh(cert)
            uploaded_count += 1
            results.append(
                UploadBatchItemOut(
                    filename=fname,
                    status="uploaded",
                    certificate=_to_cert_out(db, cert),
                )
            )
        except FileValidationError as exc:
            error_count += 1
            results.append(UploadBatchItemOut(filename=fname, status="error", detail=str(exc)))
        except Exception as exc:
            db.rollback()
            error_count += 1
            results.append(
                UploadBatchItemOut(filename=fname, status="error", detail=f"Upload failed: {str(exc)[:160]}")
            )

    if uploaded_count == 0 and error_count > 0:
        first_status = results[0].status if results else "error"
        code = status.HTTP_409_CONFLICT if first_status == "duplicate" else status.HTTP_400_BAD_REQUEST
        raise HTTPException(status_code=code, detail=results[0].detail or "Upload failed.")

    return CertificateUploadResponseOut(
        uploaded_count=uploaded_count,
        error_count=error_count,
        items=results,
    )


@router.get("/api/certificates/my", response_model=StudentCertificatesListOut)
def get_my_certificates(
    current_user: User = Depends(require_role(UserRole.student)),
    db: Session = Depends(get_db),
) -> StudentCertificatesListOut:
    rows = list(
        db.scalars(
            select(StudentCertificate)
            .where(StudentCertificate.student_id == current_user.id)
            .order_by(StudentCertificate.created_at.desc())
        ).all()
    )
    mode = _effective_mode()
    stats = StudentCertificateStatsOut(
        verification_mode=mode,
        is_demo_mode=mode != "live",
        total=len(rows),
        pending_ai=sum(1 for c in rows if c.ai_status in (CertificateAIStatus.pending, CertificateAIStatus.processing)),
        ai_completed=sum(1 for c in rows if c.ai_status == CertificateAIStatus.completed),
        approved=sum(1 for c in rows if c.faculty_status == FacultyReviewStatus.approved),
        rejected=sum(1 for c in rows if c.faculty_status == FacultyReviewStatus.rejected),
        info_requested=sum(1 for c in rows if c.faculty_status == FacultyReviewStatus.info_requested),
    )
    return StudentCertificatesListOut(stats=stats, items=[_to_cert_out(db, c) for c in rows])


@router.get("/api/certificates/{cert_id}", response_model=CertificateDetailOut)
def get_certificate_detail(
    cert_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CertificateDetailOut:
    cert = db.get(StudentCertificate, cert_id)
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found")
    _assert_can_view(current_user, cert)
    return _to_cert_detail(db, cert)


@router.get("/api/certificates/{cert_id}/verification", response_model=CertificateDetailOut)
def get_certificate_verification(
    cert_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CertificateDetailOut:
    """Return full QR verification status, decoded QR content, and field comparison."""
    cert = db.get(StudentCertificate, cert_id)
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found")
    _assert_can_view(current_user, cert)
    return _to_cert_detail(db, cert)


@router.post("/api/certificates/{cert_id}/resubmit", response_model=StudentCertificateOut, status_code=status.HTTP_201_CREATED)
@limiter.limit(_cert_rate_limit)
async def resubmit_certificate(
    request: Request,
    cert_id: str,
    file: UploadFile = File(...),
    title: str | None = Form(default=None),
    certificate_number: str | None = Form(default=None),
    issuing_organization: str | None = Form(default=None),
    course_name: str | None = Form(default=None),
    issue_date: str | None = Form(default=None),
    expiry_date: str | None = Form(default=None),
    verification_url: str | None = Form(default=None),
    current_user: User = Depends(require_role(UserRole.student)),
    db: Session = Depends(get_db),
) -> StudentCertificateOut:
    """Allow students to resubmit a corrected certificate when rejected or additional info was requested."""
    prev = db.get(StudentCertificate, cert_id)
    if prev is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Original certificate not found")
    if prev.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    if prev.faculty_status not in (FacultyReviewStatus.rejected, FacultyReviewStatus.info_requested):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only rejected certificates or those requesting additional documents can be resubmitted.",
        )

    raw = await file.read(settings.certificate_max_file_bytes + 1)
    if len(raw) > settings.certificate_max_file_bytes:
        raise HTTPException(status_code=400, detail="File exceeds maximum allowed size of 10 MB.")
    digest = compute_sha256(raw)
    if digest == prev.sha256_hash:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Please upload a corrected certificate file rather than the exact same file.",
        )

    try:
        stored_name, safe_orig, content_type, sha_hex = save_certificate_bytes(file.filename or "resubmitted.pdf", raw)
    except FileValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    new_cert = StudentCertificate(
        student_id=current_user.id,
        student_name=current_user.name,
        student_roll_number=current_user.roll_number,
        title=(title or prev.title).strip()[:220],
        certificate_number=(certificate_number if certificate_number is not None else prev.certificate_number),
        issuing_organization=(issuing_organization if issuing_organization is not None else prev.issuing_organization),
        course_name=(course_name if course_name is not None else prev.course_name),
        issue_date=(issue_date if issue_date is not None else prev.issue_date),
        expiry_date=(expiry_date if expiry_date is not None else prev.expiry_date),
        verification_url=(verification_url if verification_url is not None else prev.verification_url),
        resubmitted_from_id=prev.id,
        attempt_number=(prev.attempt_number or 1) + 1,
        original_filename=safe_orig,
        stored_filename=stored_name,
        content_type=content_type,
        file_size_bytes=len(raw),
        sha256_hash=sha_hex,
        ai_status=CertificateAIStatus.pending,
        ai_classification=CertificateClassification.PENDING,
        faculty_status=FacultyReviewStatus.pending,
        is_demo_seed=False,
    )
    db.add(new_cert)
    db.flush()
    db.add(
        CertificateAuditLog(
            certificate_id=new_cert.id,
            actor_id=current_user.id,
            actor_role=current_user.role.value,
            action="certificate_resubmitted",
            detail=f"Resubmitted corrected certificate (attempt #{new_cert.attempt_number}) referencing {prev.id}.",
            metadata_json={"resubmitted_from_id": prev.id, "attempt_number": new_cert.attempt_number},
        )
    )
    db.commit()
    db.refresh(new_cert)
    return _to_cert_out(db, new_cert)


@router.get("/api/certificates/{cert_id}/file")
def preview_certificate_file(
    cert_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FileResponse:
    """Secure role-authorized certificate preview/download (never publicly exposed)."""
    cert = db.get(StudentCertificate, cert_id)
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found")
    _assert_can_view(current_user, cert)
    target = resolve_certificate_file(cert.stored_filename)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate file missing")
    return FileResponse(
        path=str(target),
        media_type=cert.content_type,
        headers={
            "Content-Disposition": f'inline; filename="{cert.original_filename}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.delete("/api/certificates/{cert_id}")
def delete_student_certificate(
    cert_id: str,
    current_user: User = Depends(require_role(UserRole.student)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    cert = db.get(StudentCertificate, cert_id)
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found")
    if cert.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    if cert.faculty_status in (FacultyReviewStatus.approved, FacultyReviewStatus.rejected):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Approved or rejected certificates cannot be deleted.",
        )
    delete_certificate_file(cert.stored_filename)
    db.delete(cert)
    db.commit()
    return {"status": "deleted", "id": cert_id}


# ---------------------------------------------------------------------------
# Faculty / Management / Admin Endpoints (strict backend RBAC)
# ---------------------------------------------------------------------------


@router.get("/api/faculty/certificates/statistics", response_model=FacultyCertificateStatsOut)
def get_faculty_certificate_statistics(
    _: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> FacultyCertificateStatsOut:
    rows = list(db.scalars(select(StudentCertificate)).all())
    mode = _effective_mode()
    officially_verified = sum(1 for c in rows if c.ai_classification == CertificateClassification.VERIFIED)
    suspected_fraud = sum(
        1 for c in rows if c.ai_classification in (CertificateClassification.SUSPECTED_FRAUD, CertificateClassification.SUSPICIOUS)
    )
    manual_review_req = sum(
        1 for c in rows if c.ai_classification in (CertificateClassification.MANUAL_REVIEW, CertificateClassification.UNVERIFIABLE, CertificateClassification.LIKELY_VALID)
    )
    pending_ver = sum(
        1 for c in rows if c.ai_status in (CertificateAIStatus.pending, CertificateAIStatus.processing) or c.ai_classification == CertificateClassification.PENDING
    )
    return FacultyCertificateStatsOut(
        verification_mode=mode,
        is_demo_mode=mode != "live",
        total_submitted=len(rows),
        ai_completed=sum(1 for c in rows if c.ai_status == CertificateAIStatus.completed),
        ai_pending=pending_ver,
        ai_failed=sum(1 for c in rows if c.ai_status == CertificateAIStatus.failed),
        verified=officially_verified,
        officially_verified=officially_verified,
        suspected_fraud=suspected_fraud,
        manual_review_required=manual_review_req,
        pending_verification=pending_ver,
        likely_valid=sum(1 for c in rows if c.ai_classification == CertificateClassification.LIKELY_VALID),
        manual_review=sum(1 for c in rows if c.ai_classification == CertificateClassification.MANUAL_REVIEW),
        suspicious=sum(1 for c in rows if c.ai_classification == CertificateClassification.SUSPICIOUS),
        unverifiable=sum(1 for c in rows if c.ai_classification == CertificateClassification.UNVERIFIABLE),
        pending_faculty_review=sum(
            1 for c in rows if c.faculty_status in (FacultyReviewStatus.pending, FacultyReviewStatus.manual_verification)
        ),
        approved=sum(1 for c in rows if c.faculty_status == FacultyReviewStatus.approved),
        rejected=sum(1 for c in rows if c.faculty_status == FacultyReviewStatus.rejected),
        info_requested=sum(1 for c in rows if c.faculty_status == FacultyReviewStatus.info_requested),
    )


@router.get("/api/faculty/certificates/issuers", response_model=list[CertificateIssuerOut])
def list_certificate_issuers(
    _: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> list[CertificateIssuerOut]:
    rows = list(db.scalars(select(CertificateIssuer).order_by(CertificateIssuer.name)).all())
    return [CertificateIssuerOut.model_validate(i) for i in rows]


@router.get("/api/faculty/certificates/batch-jobs/{job_id}", response_model=BatchJobOut)
def get_batch_job_status(
    job_id: str,
    _: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> BatchJobOut:
    job = db.get(CertificateBatchJob, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Batch job not found")
    return BatchJobOut.model_validate(job)


@router.get("/api/faculty/certificates", response_model=list[StudentCertificateOut])
def list_faculty_certificates(
    classification: str | None = Query(default=None),
    faculty_status: str | None = Query(default=None),
    ai_status: str | None = Query(default=None),
    search: str | None = Query(default=None),
    _: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> list[StudentCertificateOut]:
    stmt = select(StudentCertificate).order_by(StudentCertificate.created_at.desc())
    if classification and classification.strip().upper() != "ALL":
        cls_key = classification.strip().upper()
        try:
            cls_enum = CertificateClassification(cls_key)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid classification filter") from exc
        if cls_enum == CertificateClassification.PENDING:
            stmt = stmt.where(
                or_(
                    StudentCertificate.ai_classification == CertificateClassification.PENDING,
                    StudentCertificate.ai_status.in_([CertificateAIStatus.pending, CertificateAIStatus.processing]),
                )
            )
        else:
            stmt = stmt.where(StudentCertificate.ai_classification == cls_enum)
    if faculty_status and faculty_status.strip().lower() != "all":
        try:
            stmt = stmt.where(
                StudentCertificate.faculty_status == FacultyReviewStatus(faculty_status.strip().lower())
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid faculty_status filter") from exc
    if ai_status and ai_status.strip().lower() != "all":
        try:
            stmt = stmt.where(
                StudentCertificate.ai_status == CertificateAIStatus(ai_status.strip().lower())
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid ai_status filter") from exc
    if search and search.strip():
        needle = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                StudentCertificate.student_name.ilike(needle),
                StudentCertificate.student_roll_number.ilike(needle),
                StudentCertificate.certificate_number.ilike(needle),
                StudentCertificate.title.ilike(needle),
                StudentCertificate.issuing_organization.ilike(needle),
            )
        )
    rows = list(db.scalars(stmt).all())
    return [_to_cert_out(db, c) for c in rows]


@router.get("/api/faculty/certificates/{cert_id}/verification", response_model=CertificateDetailOut)
def get_faculty_certificate_verification(
    cert_id: str,
    _: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> CertificateDetailOut:
    """Return full QR verification evidence and field-by-field comparison for faculty."""
    cert = db.get(StudentCertificate, cert_id)
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found")
    return _to_cert_detail(db, cert)


@router.get("/api/faculty/certificates/{cert_id}", response_model=CertificateDetailOut)
def get_faculty_certificate_detail(
    cert_id: str,
    _: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> CertificateDetailOut:
    cert = db.get(StudentCertificate, cert_id)
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found")
    return _to_cert_detail(db, cert)


@router.post("/api/faculty/certificates/{cert_id}/verify", response_model=CertificateDetailOut)
@limiter.limit(_cert_rate_limit)
def verify_certificate_endpoint(
    request: Request,
    cert_id: str,
    current_user: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> CertificateDetailOut:
    """Run (or retry) AI verification for a single certificate."""
    cert = db.get(StudentCertificate, cert_id)
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found")
    verify_single_certificate(
        db,
        cert,
        actor_id=current_user.id,
        actor_role=current_user.role.value,
    )
    db.refresh(cert)
    return _to_cert_detail(db, cert)


@router.post(
    "/api/faculty/certificates/batch-verify",
    response_model=BatchJobOut,
    status_code=status.HTTP_202_ACCEPTED,
)
@limiter.limit(_cert_rate_limit)
def batch_verify_certificates(
    request: Request,
    payload: BatchVerifyRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> BatchJobOut:
    """Launch asynchronous bulk AI analysis without auto-approving or auto-rejecting."""
    unique_ids = list(dict.fromkeys(payload.certificate_ids))
    job = CertificateBatchJob(
        initiated_by=current_user.id,
        verification_mode=_effective_mode(),
        status="queued",
        total_count=len(unique_ids),
        processed_count=0,
        success_count=0,
        failure_count=0,
        certificate_ids_json=unique_ids,
        results_json=[],
    )
    db.add(job)
    db.add(
        CertificateAuditLog(
            certificate_id=None,
            actor_id=current_user.id,
            actor_role=current_user.role.value,
            action="batch_verification_started",
            detail=f"Started batch AI verification for {len(unique_ids)} certificate(s).",
            metadata_json={"certificate_ids": unique_ids},
        )
    )
    db.commit()
    db.refresh(job)

    background_tasks.add_task(
        run_batch_verification_job,
        job.id,
        current_user.id,
        current_user.role.value,
    )
    return BatchJobOut.model_validate(job)


def _record_faculty_decision(
    db: Session,
    cert: StudentCertificate,
    faculty: User,
    decision: FacultyReviewStatus,
    comment: str,
) -> CertificateDetailOut:
    now = datetime.now(timezone.utc)
    cert.faculty_status = decision
    cert.faculty_feedback = comment.strip() or None
    cert.reviewed_by = faculty.id
    cert.reviewed_at = now
    cert.updated_at = now
    db.add(
        FacultyCertificateDecision(
            certificate_id=cert.id,
            faculty_id=faculty.id,
            faculty_name=faculty.name,
            decision=decision,
            comment=comment.strip(),
            ai_classification_at_decision=cert.ai_classification.value if cert.ai_classification else None,
        )
    )
    db.add(
        CertificateAuditLog(
            certificate_id=cert.id,
            actor_id=faculty.id,
            actor_role=faculty.role.value,
            action=f"faculty_{decision.value}",
            detail=comment.strip() or f"Faculty marked certificate as {decision.value}.",
            metadata_json={
                "decision": decision.value,
                "ai_classification": cert.ai_classification.value if cert.ai_classification else None,
            },
        )
    )
    db.commit()
    db.refresh(cert)
    return _to_cert_detail(db, cert)


@router.post("/api/faculty/certificates/{cert_id}/approve", response_model=CertificateDetailOut)
def approve_certificate(
    cert_id: str,
    payload: FacultyDecisionRequest,
    current_user: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> CertificateDetailOut:
    cert = db.get(StudentCertificate, cert_id)
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found")
    return _record_faculty_decision(
        db, cert, current_user, FacultyReviewStatus.approved, payload.comment
    )


@router.post("/api/faculty/certificates/{cert_id}/reject", response_model=CertificateDetailOut)
def reject_certificate(
    cert_id: str,
    payload: RequiredCommentDecisionRequest,
    current_user: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> CertificateDetailOut:
    cert = db.get(StudentCertificate, cert_id)
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found")
    return _record_faculty_decision(
        db, cert, current_user, FacultyReviewStatus.rejected, payload.comment
    )


@router.post("/api/faculty/certificates/{cert_id}/request-information", response_model=CertificateDetailOut)
def request_certificate_info(
    cert_id: str,
    payload: RequiredCommentDecisionRequest,
    current_user: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> CertificateDetailOut:
    cert = db.get(StudentCertificate, cert_id)
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found")
    return _record_faculty_decision(
        db, cert, current_user, FacultyReviewStatus.info_requested, payload.comment
    )


@router.post("/api/faculty/certificates/{cert_id}/manual-review", response_model=CertificateDetailOut)
@router.post("/api/faculty/certificates/{cert_id}/manual-verification", response_model=CertificateDetailOut)
def mark_manual_verification(
    cert_id: str,
    payload: FacultyDecisionRequest,
    current_user: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> CertificateDetailOut:
    cert = db.get(StudentCertificate, cert_id)
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found")
    return _record_faculty_decision(
        db,
        cert,
        current_user,
        FacultyReviewStatus.manual_verification,
        payload.comment or "Marked for manual verification.",
    )


@router.get("/api/faculty/certificates/{cert_id}/audit", response_model=list[CertificateAuditLogOut])
def get_certificate_audit(
    cert_id: str,
    _: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> list[CertificateAuditLogOut]:
    cert = db.get(StudentCertificate, cert_id)
    if cert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Certificate not found")
    logs = list(
        db.scalars(
            select(CertificateAuditLog)
            .where(CertificateAuditLog.certificate_id == cert_id)
            .order_by(CertificateAuditLog.created_at.desc())
        ).all()
    )
    return [CertificateAuditLogOut.model_validate(a) for a in logs]


@router.post("/api/admin/certificates/reset-demo")
def reset_demo_certificates(
    current_user: User = Depends(require_role(UserRole.admin)),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    """Reset synthetic demo certificates without removing real student uploads."""
    return reset_certificate_demo_data(db, current_user.id, current_user.role.value)
