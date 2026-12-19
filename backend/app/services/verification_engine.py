from __future__ import annotations

from datetime import date, datetime, timezone
import re
from typing import Any
from urllib.parse import urlparse

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import SessionLocal
from app.models.certificates import (
    CertificateAIStatus,
    CertificateAuditLog,
    CertificateBatchJob,
    CertificateClassification,
    CertificateIssuer,
    CertificateVerification,
    StudentCertificate,
    VerificationEvidence,
)
from app.services.certificate_comparison import compare_certificate_fields, normalize_text
from app.services.certificate_ocr import explain_mismatches_with_ai, extract_certificate_details
from app.services.certificate_storage import resolve_certificate_file
from app.services.issuer_verification import (
    DEMO_SIMULATED_LABEL,
    verify_with_issuer,
)
from app.services.qr_extraction import extract_qr_codes_from_certificate

STATUS_BANNERS: dict[CertificateClassification, str] = {
    CertificateClassification.VERIFIED: (
        "OFFICIALLY VERIFIED — Certificate details match the issuer's records."
    ),
    CertificateClassification.SUSPECTED_FRAUD: (
        "WARNING — Certificate information does not match official issuer records. "
        "Suspected fraudulent or altered certificate. Faculty investigation required."
    ),
    CertificateClassification.MANUAL_REVIEW: (
        "MANUAL REVIEW REQUIRED — Official authenticity could not be established automatically."
    ),
    CertificateClassification.PENDING: (
        "PENDING VERIFICATION — Analysis has not finished."
    ),
}

_ID_FORMAT_RE = re.compile(r"^[A-Z0-9][A-Z0-9/_-]{4,40}$", re.IGNORECASE)


def _parse_iso_date(raw: str | None) -> date | None:
    if not raw:
        return None
    s = raw.strip()
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return None


def _identify_issuer(
    db: Session,
    issuing_org: str | None,
    verification_url: str | None,
    cert_number: str | None,
) -> tuple[CertificateIssuer | None, str]:
    """Identify issuer from DB registry by exact/partial name, trusted URL domain, or ID prefix."""
    issuers = list(
        db.scalars(
            select(CertificateIssuer).where(CertificateIssuer.is_active.is_(True))
        ).all()
    )
    org_n = normalize_text(issuing_org)
    url_host = ""
    if verification_url:
        try:
            url_host = (urlparse(verification_url).hostname or "").lower()
        except ValueError:
            url_host = ""
    id_u = (cert_number or "").strip().upper()

    if org_n:
        for iss in issuers:
            if normalize_text(iss.name) == org_n or normalize_text(iss.short_name) == org_n:
                return iss, "name_exact"
        for iss in issuers:
            if (
                normalize_text(iss.name) in org_n
                or org_n in normalize_text(iss.name)
                or (len(iss.short_name) >= 3 and normalize_text(iss.short_name) in org_n)
            ):
                return iss, "name_partial"

    if url_host:
        for iss in issuers:
            if any(
                url_host == d.lower() or url_host.endswith(f".{d.lower()}")
                for d in (iss.trusted_domains or [])
            ):
                return iss, "trusted_domain"

    if id_u:
        prefix_map = {
            "NTI-": "novara-tech",
            "ACA-": "astra-cloud",
            "MDG-": "meridian-data",
            "HRC-": "helios-robotics",
            "VOL-": "vertex-open",
            "KSL-": "kestrel-security",
            "SDF-": "solstice-design",
        }
        for prefix, iss_id in prefix_map.items():
            if id_u.startswith(prefix):
                found = next((i for i in issuers if i.id == iss_id), None)
                if found is not None:
                    return found, "id_prefix"

    return None, "unknown"


def _add_risk(
    risks: list[dict[str, str]],
    code: str,
    severity: str,
    title: str,
    detail: str,
) -> None:
    risks.append({"code": code, "severity": severity, "title": title, "detail": detail})


def _effective_mode(mode_override: str | None = None) -> str:
    raw = (mode_override or settings.certificate_verification_mode or "mock").strip().lower()
    return "live" if raw == "live" else "mock"


def verify_single_certificate(
    db: Session,
    cert: StudentCertificate,
    *,
    actor_id: str | None = None,
    actor_role: str | None = "system",
    batch_job_id: str | None = None,
    mode_override: str | None = None,
) -> CertificateVerification:
    """Execute real QR-based AI Certificate Verification pipeline and persist full evidence.

    Outcomes: VERIFIED | SUSPECTED_FRAUD | MANUAL_REVIEW | PENDING.
    Never declares fraud based solely on unreachable URLs, missing QR codes, or AI guesses.
    """
    now = datetime.now(timezone.utc)
    mode = _effective_mode(mode_override)
    is_simulated = mode != "live"

    cert.ai_status = CertificateAIStatus.processing
    cert.ai_classification = CertificateClassification.PENDING
    db.flush()

    try:
        file_path = resolve_certificate_file(cert.stored_filename)
        if file_path is None:
            raise FileNotFoundError("Stored certificate file is missing from secure storage.")

        # 1. QR Code Extraction (OpenCV + optional Pyzbar over rendered PDF pages or image)
        qr_result = extract_qr_codes_from_certificate(file_path, cert.content_type)
        decoded_qr_list: list[dict[str, Any]] = list(qr_result.get("qr_codes") or [])
        primary_qr_url: str | None = qr_result.get("primary_qr_url")
        primary_qr_id: str | None = qr_result.get("primary_qr_identifier")
        annotation_urls: list[str] = list(qr_result.get("explicit_annotation_urls") or [])

        # 2. OCR / PDF Text Extraction (Gemini called ONLY when fields are sparse & key configured)
        extracted = extract_certificate_details(file_path, cert.content_type, use_ai_fallback=True)
        extracted["qr_engine"] = qr_result.get("engine")
        extracted["qr_pages_scanned"] = qr_result.get("pages_scanned")
        extracted["qr_count"] = qr_result.get("qr_count")

        # Merge submitted metadata + extracted text + QR identifier
        effective_student_name = extracted.get("student_name") or cert.student_name
        effective_cert_id = cert.certificate_number or primary_qr_id or extracted.get("certificate_number")
        effective_issuer_name = cert.issuing_organization or extracted.get("issuing_organization")
        effective_course = cert.course_name or extracted.get("course_name")
        effective_issue_date = cert.issue_date or extracted.get("issue_date")
        effective_expiry_date = cert.expiry_date or extracted.get("expiry_date")

        # Prefer decoded QR URL; fall back to PDF annotation URL, extracted text URL, then form URL
        explicit_url = (
            primary_qr_url
            or (annotation_urls[0] if annotation_urls else None)
            or extracted.get("verification_url")
            or cert.verification_url
        )

        # Save decoded QR URL on certificate record for quick table display
        cert.qr_verification_url = primary_qr_url or (explicit_url if annotation_urls else None)

        # 3. Identify official issuer
        issuer, issuer_match_method = _identify_issuer(
            db, effective_issuer_name, explicit_url, effective_cert_id
        )
        if issuer is not None:
            cert.issuer_id = issuer.id

        issuer_ident = {
            "matched": issuer is not None,
            "match_method": issuer_match_method,
            "issuer_id": issuer.id if issuer else None,
            "issuer_name": issuer.name if issuer else (effective_issuer_name or "Unknown"),
            "official_website": issuer.official_website if issuer else None,
            "verification_portal_url": issuer.verification_portal_url if issuer else None,
            "trusted_domains": issuer.trusted_domains if issuer else [],
            "verification_methods": issuer.verification_methods if issuer else [],
            "is_synthetic_demo": bool(issuer.is_synthetic_demo) if issuer else False,
        }

        risks: list[dict[str, str]] = []
        inconsistencies: list[str] = []
        supporting: list[str] = []
        verified_facts: list[str] = []

        if primary_qr_url:
            verified_facts.append(
                f"Decoded QR verification URL ({qr_result.get('engine')}): {primary_qr_url}"
            )
            if cert.verification_url and cert.verification_url.strip().rstrip("/") != primary_qr_url.strip().rstrip("/"):
                _add_risk(
                    risks,
                    "QR_URL_FORM_MISMATCH",
                    "medium",
                    "QR URL differs from submitted URL",
                    f"QR code points to '{primary_qr_url}', while submitted form listed '{cert.verification_url}'.",
                )
        elif primary_qr_id:
            verified_facts.append(f"Decoded QR certificate identifier: {primary_qr_id}")
        elif explicit_url:
            verified_facts.append(f"No QR code detected; using explicit verification URL: {explicit_url}")
            _add_risk(
                risks,
                "NO_QR_CODE",
                "low",
                "No QR code detected on certificate",
                "Scanned document pages did not contain a readable QR code; fell back to explicit verification URL.",
            )
        else:
            _add_risk(
                risks,
                "NO_QR_OR_URL",
                "medium",
                "No QR code or official verification URL",
                "Neither a scannable QR code nor an explicit verification URL was found. Routing to MANUAL_REVIEW.",
            )

        # Duplicate SHA-256 check across distinct certificate records
        other_dup = db.scalar(
            select(StudentCertificate.id).where(
                StudentCertificate.sha256_hash == cert.sha256_hash,
                StudentCertificate.id != cert.id,
            )
        )
        if other_dup is not None:
            _add_risk(
                risks,
                "DUPLICATE_SUBMISSION",
                "high",
                "Duplicate file hash detected",
                "Identical file bytes (SHA-256) appear in another certificate record.",
            )
            inconsistencies.append("File hash matches another submitted certificate record.")

        # Local certificate text vs logged-in student profile
        if extracted.get("student_name") and normalize_text(extracted["student_name"]) != normalize_text(cert.student_name):
            _add_risk(
                risks,
                "STUDENT_NAME_MISMATCH",
                "high",
                "Student name differs from certificate text",
                f"Certificate text lists '{extracted['student_name']}', while student account is '{cert.student_name}'.",
            )
            inconsistencies.append(
                f"Extracted holder name '{extracted['student_name']}' differs from account name '{cert.student_name}'."
            )

        # Date sanity checks
        issue_dt = _parse_iso_date(effective_issue_date)
        expiry_dt = _parse_iso_date(effective_expiry_date)
        if issue_dt and issue_dt > date.today():
            _add_risk(
                risks,
                "FUTURE_ISSUE_DATE",
                "medium",
                "Issue date is in the future",
                f"Issue date {issue_dt.isoformat()} is after today's date.",
            )
            inconsistencies.append("Issue date is in the future.")
        if issue_dt and expiry_dt and expiry_dt < issue_dt:
            _add_risk(
                risks,
                "INCONSISTENT_DATES",
                "medium",
                "Expiry date precedes issue date",
                f"Expiry {expiry_dt.isoformat()} is earlier than issue {issue_dt.isoformat()}.",
            )
            inconsistencies.append("Expiry date precedes issue date.")

        if not effective_cert_id:
            _add_risk(
                risks,
                "MISSING_CERTIFICATE_ID",
                "medium",
                "Missing certificate ID",
                "No certificate number was extracted or submitted.",
            )
        elif not _ID_FORMAT_RE.match(effective_cert_id):
            _add_risk(
                risks,
                "INVALID_CERTIFICATE_ID_FORMAT",
                "low",
                "Unusual certificate ID format",
                f"Certificate ID '{effective_cert_id}' does not match standard alphanumeric format.",
            )

        for flag in extracted.get("metadata_flags") or []:
            _add_risk(
                risks,
                "METADATA_REVIEW_NOTE",
                "low",
                "Document metadata review indicator",
                f"{flag} Note: metadata alone does not establish forgery.",
            )

        # 4. Official Issuer Verification (ONLY if we have a QR/explicit URL or QR identifier)
        issuer_data: dict[str, str | None] = {}
        sources_searched: list[dict[str, Any]] = []
        evidence_records = []
        has_verifiable_target = bool(explicit_url or primary_qr_id)

        if has_verifiable_target:
            issuer_res = verify_with_issuer(
                mode=mode,
                certificate_number=effective_cert_id,
                student_name=cert.student_name,
                course_name=effective_course,
                issue_date=effective_issue_date,
                expiry_date=effective_expiry_date,
                verification_url=explicit_url,
                issuer=issuer,
            )
            sources_searched = issuer_res.sources_searched
            evidence_records = issuer_res.evidence
            issuer_data = dict(issuer_res.issuer_data or {})
            if issuer_res.notes:
                verified_facts.extend(issuer_res.notes)

            if issuer_res.ssrf_blocked:
                _add_risk(
                    risks,
                    "UNSAFE_VERIFICATION_URL",
                    "high",
                    "Unsafe verification URL blocked",
                    "Only safe HTTPS public URLs are permitted (localhost/private IPs/HTTP rejected).",
                )
            if issuer_res.untrusted_domain:
                _add_risk(
                    risks,
                    "UNTRUSTED_DOMAIN",
                    "high",
                    "Verification URL domain not in trusted issuer registry",
                    "Automatic verification cannot trust unverified domains; routed to MANUAL_REVIEW.",
                )
            if issuer_res.portal_restricted:
                _add_risk(
                    risks,
                    "PORTAL_AUTH_OR_CAPTCHA",
                    "medium",
                    "Issuer portal requires login or CAPTCHA",
                    "Verification stopped without bypassing access controls; manual faculty review required.",
                )
            if issuer_res.unreachable:
                _add_risk(
                    risks,
                    "PORTAL_UNREACHABLE",
                    "medium",
                    "Official verification website unreachable",
                    "Could not fetch issuer record; unreachable sites are routed to MANUAL_REVIEW (not fraud).",
                )
            if issuer_res.no_public_mechanism:
                _add_risk(
                    risks,
                    "NO_PUBLIC_VERIFICATION",
                    "low",
                    "No public online verification portal",
                    "Issuer has no publicly accessible online verification endpoint.",
                )
            if issuer_res.record_revoked:
                _add_risk(
                    risks,
                    "CERTIFICATE_REVOKED",
                    "high",
                    "Issuer reports certificate is revoked",
                    "Official issuer record explicitly marks this certificate as revoked.",
                )
                inconsistencies.append("Official issuer record reports status: REVOKED.")
            if issuer_res.explicit_invalid:
                _add_risk(
                    risks,
                    "ISSUER_INVALID_RECORD",
                    "high",
                    "Issuer explicitly reported invalid certificate ID",
                    "Official issuer registry explicitly rejected this certificate ID as invalid/unissued.",
                )
                inconsistencies.append("Official issuer explicitly reported the certificate ID as invalid.")
        else:
            issuer_res = None

        # 5. Deterministic 6-field comparison against retrieved official issuer data
        submitted_fields = {
            "holder_name": cert.student_name,
            "certificate_id": effective_cert_id,
            "issuing_organization": effective_issuer_name,
            "course_title": effective_course,
            "issue_date": effective_issue_date,
            "expiry_date": effective_expiry_date,
        }
        comparison_result = compare_certificate_fields(
            submitted=submitted_fields,
            official=issuer_data if (issuer_res and issuer_res.record_found) else {},
        )
        field_comparisons: list[dict[str, Any]] = comparison_result["comparisons"]
        mismatches: list[str] = list(comparison_result["mismatches"])
        critical_mismatches: list[str] = list(comparison_result["critical_mismatches"])

        if issuer_res and issuer_res.record_found:
            for note in mismatches:
                if note not in inconsistencies:
                    inconsistencies.append(note)
            if critical_mismatches:
                _add_risk(
                    risks,
                    "OFFICIAL_FIELD_MISMATCH",
                    "high",
                    "Official issuer record mismatch",
                    f"{len(critical_mismatches)} critical field(s) do not match official issuer records.",
                )
            elif not issuer_res.record_revoked:
                supporting.append(
                    f"{comparison_result['matched_count']}/{comparison_result['compared_count']} published fields match "
                    + ("simulated issuer records." if is_simulated else "official issuer records.")
                )

        # 6. EXACT 4-Outcome Deterministic Decision Engine
        if issuer_res is not None and (
            issuer_res.explicit_invalid
            or (
                issuer_res.record_found
                and (issuer_res.record_revoked or len(critical_mismatches) > 0)
            )
        ):
            classification = CertificateClassification.SUSPECTED_FRAUD
            base_explanation = (
                "Official issuer verification returned conflicting or revoked/invalid certificate records. "
                + (" ".join(mismatches[:3]) if mismatches else "Issuer reported status as revoked or invalid.")
                + " Faculty investigation is required."
            )
            recommended_action = (
                "Inspect the field-by-field comparison and contact the issuer directly before rejecting or escalating."
            )
        elif (
            issuer_res is not None
            and issuer is not None
            and issuer_res.record_found
            and not issuer_res.record_revoked
            and not issuer_res.explicit_invalid
            and not issuer_res.untrusted_domain
            and not issuer_res.ssrf_blocked
            and not issuer_res.portal_restricted
            and not issuer_res.unreachable
            and comparison_result["all_critical_match"]
            and other_dup is None
            and not any(r["code"] == "STUDENT_NAME_MISMATCH" for r in risks)
        ):
            classification = CertificateClassification.VERIFIED
            base_explanation = (
                "QR/official issuer verification reached a trusted issuer source, confirmed an active record, "
                "and all critical certificate details matched."
            )
            recommended_action = "Review the verified evidence summary and approve certificate."
        else:
            classification = CertificateClassification.MANUAL_REVIEW
            if not has_verifiable_target:
                base_explanation = (
                    "No readable QR code or explicit official verification URL was found on this certificate. "
                    "Automated authenticity checks cannot verify it; manual faculty review is required."
                )
            elif issuer_res and issuer_res.portal_restricted:
                base_explanation = (
                    "The issuer's verification portal requires login or CAPTCHA. "
                    "Access controls were respected without bypassing; please verify manually."
                )
            elif issuer_res and issuer_res.unreachable:
                base_explanation = (
                    "The official verification URL could not be reached. "
                    "An inaccessible website does NOT indicate fraud — manual verification is required."
                )
            elif issuer_res and issuer_res.untrusted_domain:
                base_explanation = (
                    "The QR or verification URL domain is not in Campus360's trusted issuer registry. "
                    "Confirm issuer authenticity manually before taking action."
                )
            else:
                base_explanation = (
                    "Official authenticity could not be established automatically from the available evidence. "
                    "Please inspect the original document and confirm directly with the issuing organization."
                )
            recommended_action = (
                "Verify manually with the issuer or request additional official supporting documentation."
            )

        status_banner = STATUS_BANNERS[classification]

        # Optional Gemini phrasing ONLY for neutral mismatch explanation (never deciding status!)
        explanation = explain_mismatches_with_ai(
            mismatches=mismatches,
            comparisons=field_comparisons,
            fallback_explanation=base_explanation,
        )

        if is_simulated:
            verified_facts.insert(0, f"{DEMO_SIMULATED_LABEL}: Issuer verification responses are simulated.")

        ai_interpretation = (
            f"{'[' + DEMO_SIMULATED_LABEL + '] ' if is_simulated else ''}"
            f"{status_banner} Final approval or rejection authority rests solely with authorized faculty."
        )

        official_matches = [
            {
                "source_name": e.source_name,
                "source_url": e.source_url,
                "match_status": e.match_status,
                "comparison": e.comparison,
                "is_simulated": e.is_simulated,
                "retrieved_at": e.retrieved_at.isoformat(),
            }
            for e in evidence_records
            if e.is_official
        ]

        verification = CertificateVerification(
            certificate_id=cert.id,
            batch_job_id=batch_job_id,
            verification_mode=mode,
            is_simulated=is_simulated,
            status="completed",
            classification=classification,
            extracted_json={
                **extracted,
                "merged_student_name": effective_student_name,
                "merged_certificate_number": effective_cert_id,
                "merged_issuing_organization": effective_issuer_name,
                "merged_course_name": effective_course,
                "merged_issue_date": effective_issue_date,
                "merged_expiry_date": effective_expiry_date,
                "merged_verification_url": explicit_url,
                "annotation_urls": annotation_urls,
            },
            decoded_qr_json=decoded_qr_list,
            qr_url=primary_qr_url or (explicit_url if annotation_urls else None),
            issuer_identification_json=issuer_ident,
            issuer_data_json=issuer_data,
            field_comparison_json=field_comparisons,
            mismatches_json=mismatches,
            status_banner=status_banner,
            sources_searched_json=sources_searched,
            official_matches_json=official_matches,
            supporting_evidence_json=supporting,
            inconsistencies_json=inconsistencies,
            risk_indicators_json=risks,
            verified_facts_json=verified_facts,
            ai_interpretation=ai_interpretation,
            explanation=explanation,
            recommended_action=recommended_action,
            analyzed_at=now,
        )
        db.add(verification)
        db.flush()

        for ev in evidence_records:
            db.add(
                VerificationEvidence(
                    verification_id=verification.id,
                    source_name=ev.source_name,
                    source_url=ev.source_url,
                    source_type=ev.source_type,
                    is_official=ev.is_official,
                    is_simulated=ev.is_simulated,
                    match_status=ev.match_status,
                    comparison_json=ev.comparison,
                    snippet=ev.snippet,
                    retrieved_at=ev.retrieved_at,
                )
            )

        cert.ai_status = CertificateAIStatus.completed
        cert.ai_classification = classification
        cert.updated_at = now

        db.add(
            CertificateAuditLog(
                certificate_id=cert.id,
                actor_id=actor_id,
                actor_role=actor_role,
                action="ai_verification_completed",
                detail=(
                    f"QR verification ({mode}) classified as {classification.value} "
                    f"(QR codes: {len(decoded_qr_list)}, mismatches: {len(mismatches)})."
                ),
                metadata_json={
                    "verification_id": verification.id,
                    "classification": classification.value,
                    "mode": mode,
                    "is_simulated": is_simulated,
                    "qr_count": len(decoded_qr_list),
                    "mismatch_count": len(mismatches),
                    "batch_job_id": batch_job_id,
                },
            )
        )
        db.commit()
        db.refresh(verification)
        return verification

    except Exception as exc:
        db.rollback()
        cert.ai_status = CertificateAIStatus.failed
        cert.ai_classification = CertificateClassification.MANUAL_REVIEW
        cert.updated_at = datetime.now(timezone.utc)
        failed_ver = CertificateVerification(
            certificate_id=cert.id,
            batch_job_id=batch_job_id,
            verification_mode=mode,
            is_simulated=is_simulated,
            status="failed",
            classification=CertificateClassification.MANUAL_REVIEW,
            status_banner=STATUS_BANNERS[CertificateClassification.MANUAL_REVIEW],
            explanation="Verification pipeline encountered an error; please retry or review manually.",
            recommended_action="Retry AI verification or inspect the original file manually.",
            error_message=str(exc)[:500],
            analyzed_at=datetime.now(timezone.utc),
        )
        db.add(failed_ver)
        db.add(
            CertificateAuditLog(
                certificate_id=cert.id,
                actor_id=actor_id,
                actor_role=actor_role,
                action="ai_verification_failed",
                detail=f"Verification failed: {str(exc)[:200]}",
                metadata_json={"batch_job_id": batch_job_id},
            )
        )
        db.commit()
        return failed_ver


def run_batch_verification_job(job_id: str, actor_id: str, actor_role: str) -> None:
    """Background runner executing QR certificate verification across multiple certificates."""
    db = SessionLocal()
    try:
        job = db.get(CertificateBatchJob, job_id)
        if job is None:
            return
        job.status = "running"
        job.started_at = datetime.now(timezone.utc)
        db.commit()

        results: list[dict[str, Any]] = []
        success = 0
        failure = 0

        for cid in list(job.certificate_ids_json or []):
            cert = db.get(StudentCertificate, cid)
            if cert is None:
                failure += 1
                results.append(
                    {
                        "certificate_id": cid,
                        "status": "failed",
                        "classification": None,
                        "error": "Certificate not found",
                    }
                )
            else:
                ver = verify_single_certificate(
                    db,
                    cert,
                    actor_id=actor_id,
                    actor_role=actor_role,
                    batch_job_id=job.id,
                    mode_override=job.verification_mode,
                )
                if ver.status == "completed":
                    success += 1
                    results.append(
                        {
                            "certificate_id": cid,
                            "title": cert.title,
                            "status": "completed",
                            "classification": ver.classification.value,
                            "verification_id": ver.id,
                        }
                    )
                else:
                    failure += 1
                    results.append(
                        {
                            "certificate_id": cid,
                            "title": cert.title,
                            "status": "failed",
                            "classification": None,
                            "error": ver.error_message,
                        }
                    )

            job.processed_count = success + failure
            job.success_count = success
            job.failure_count = failure
            job.results_json = list(results)
            db.commit()

        job.status = (
            "completed"
            if failure == 0
            else "failed"
            if success == 0
            else "partial_failure"
        )
        job.completed_at = datetime.now(timezone.utc)
        db.add(
            CertificateAuditLog(
                certificate_id=None,
                actor_id=actor_id,
                actor_role=actor_role,
                action="batch_verification_finished",
                detail=f"Batch {job.id} finished: {success} succeeded, {failure} failed out of {job.total_count}.",
                metadata_json={"batch_job_id": job.id, "status": job.status},
            )
        )
        db.commit()
    finally:
        db.close()
