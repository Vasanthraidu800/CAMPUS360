from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.certificates import (
    CertificateAuditLog,
    CertificateClassification,
    CertificateIssuer,
    FacultyCertificateDecision,
    FacultyReviewStatus,
    StudentCertificate,
)
from app.models.user import User
from app.services.certificate_storage import (
    build_minimal_certificate_pdf,
    compute_sha256,
    delete_certificate_file,
    get_certificate_upload_root,
)
from app.services.verification_engine import verify_single_certificate

# Synthetic demo issuers (ZERO real institutions impersonated!)
DEMO_ISSUERS: list[dict[str, object]] = [
    {
        "id": "novara-tech",
        "name": "Novara Technical Institute (Synthetic Demo)",
        "short_name": "NTI",
        "official_website": "https://novara-tech.campus360.example",
        "verification_portal_url": "https://verify.novara-tech.campus360.example",
        "trusted_domains": ["novara-tech.campus360.example", "verify.novara-tech.campus360.example"],
        "verification_methods": ["registry_id_lookup", "signed_pdf_url"],
        "supports_public_verification": True,
        "notes": "Synthetic engineering issuer used for hackathon demonstration.",
    },
    {
        "id": "astra-cloud",
        "name": "Astra Cloud Academy (Synthetic Demo)",
        "short_name": "ACA",
        "official_website": "https://astra-cloud.campus360.example",
        "verification_portal_url": "https://credentials.astra-cloud.campus360.example",
        "trusted_domains": ["astra-cloud.campus360.example", "credentials.astra-cloud.campus360.example"],
        "verification_methods": ["credential_registry_api"],
        "supports_public_verification": True,
        "notes": "Synthetic cloud certification body used for demo verification.",
    },
    {
        "id": "meridian-data",
        "name": "Meridian Data Guild (Synthetic Demo)",
        "short_name": "MDG",
        "official_website": "https://meridian-data.campus360.example",
        "verification_portal_url": "https://verify.meridian-data.campus360.example",
        "trusted_domains": ["meridian-data.campus360.example", "verify.meridian-data.campus360.example"],
        "verification_methods": ["public_registry"],
        "supports_public_verification": True,
        "notes": "Synthetic data engineering guild used for demo verification.",
    },
    {
        "id": "helios-robotics",
        "name": "Helios Robotics Council (Synthetic Demo)",
        "short_name": "HRC",
        "official_website": "https://helios-robotics.campus360.example",
        "verification_portal_url": "https://registry.helios-robotics.campus360.example",
        "trusted_domains": ["helios-robotics.campus360.example", "registry.helios-robotics.campus360.example"],
        "verification_methods": ["public_registry"],
        "supports_public_verification": True,
        "notes": "Synthetic robotics certification council used for demo verification.",
    },
    {
        "id": "vertex-open",
        "name": "Vertex Open Learning (Synthetic Demo)",
        "short_name": "VOL",
        "official_website": "https://vertex-open.campus360.example",
        "verification_portal_url": "https://verify.vertex-open.campus360.example",
        "trusted_domains": ["vertex-open.campus360.example", "verify.vertex-open.campus360.example"],
        "verification_methods": ["delayed_batch_registry"],
        "supports_public_verification": True,
        "notes": "Synthetic MOOC issuer demonstrating LIKELY_VALID (portal indexing delay).",
    },
    {
        "id": "kestrel-security",
        "name": "Kestrel Security Labs (Synthetic Demo)",
        "short_name": "KSL",
        "official_website": "https://kestrel-security.campus360.example",
        "verification_portal_url": "https://portal.kestrel-security.campus360.example",
        "trusted_domains": ["kestrel-security.campus360.example", "portal.kestrel-security.campus360.example"],
        "verification_methods": ["authenticated_portal_captcha"],
        "supports_public_verification": True,
        "notes": "Synthetic issuer whose verification portal requires login/CAPTCHA (routed to MANUAL_REVIEW).",
    },
    {
        "id": "solstice-design",
        "name": "Solstice Design Forum (Synthetic Demo)",
        "short_name": "SDF",
        "official_website": "https://solstice-design.campus360.example",
        "verification_portal_url": None,
        "trusted_domains": ["solstice-design.campus360.example"],
        "verification_methods": ["offline_letter_only"],
        "supports_public_verification": False,
        "notes": "Synthetic issuer without a public online verification mechanism (UNVERIFIABLE).",
    },
]

# 16 synthetic demo certificates covering ALL 5 classifications + pending batch items
DEMO_CERTIFICATES: list[dict[str, object]] = [
    # --- 4 VERIFIED ---
    {
        "key": "demo-cert-01",
        "email": "student@campus360.edu",
        "title": "Applied Machine Learning Foundations",
        "certificate_number": "NTI-2026-88412",
        "issuer_name": "Novara Technical Institute (Synthetic Demo)",
        "course_name": "Applied Machine Learning Foundations",
        "issue_date": "2026-08-14",
        "expiry_date": "2029-08-14",
        "verification_url": "https://verify.novara-tech.campus360.example/records/NTI-2026-88412",
        "scenario": "VERIFIED",
        "run_ai": True,
        "faculty_decision": ("approved", "Official simulated registry match confirmed."),
    },
    {
        "key": "demo-cert-02",
        "email": "student@campus360.edu",
        "title": "Cloud Architecture Associate",
        "certificate_number": "ACA-2026-30941",
        "issuer_name": "Astra Cloud Academy (Synthetic Demo)",
        "course_name": "Cloud Architecture Associate",
        "issue_date": "2026-09-02",
        "expiry_date": "2028-09-02",
        "verification_url": "https://credentials.astra-cloud.campus360.example/records/ACA-2026-30941",
        "scenario": "VERIFIED",
        "run_ai": True,
        "faculty_decision": None,
    },
    {
        "key": "demo-cert-03",
        "email": "student2@campus360.edu",
        "title": "Data Engineering & SQL Systems",
        "certificate_number": "MDG-2026-77105",
        "issuer_name": "Meridian Data Guild (Synthetic Demo)",
        "course_name": "Data Engineering & SQL Systems",
        "issue_date": "2026-07-20",
        "expiry_date": None,
        "verification_url": "https://verify.meridian-data.campus360.example/records/MDG-2026-77105",
        "scenario": "VERIFIED",
        "run_ai": True,
        "faculty_decision": ("approved", "Verified against simulated guild registry."),
    },
    {
        "key": "demo-cert-04",
        "email": "student3@campus360.edu",
        "title": "Embedded Robotics Control",
        "certificate_number": "HRC-2026-55210",
        "issuer_name": "Helios Robotics Council (Synthetic Demo)",
        "course_name": "Embedded Robotics Control",
        "issue_date": "2026-10-05",
        "expiry_date": None,
        "verification_url": "https://registry.helios-robotics.campus360.example/records/HRC-2026-55210",
        "scenario": "VERIFIED",
        "run_ai": True,
        "faculty_decision": None,
    },
    # --- 3 LIKELY_VALID ---
    {
        "key": "demo-cert-05",
        "email": "student@campus360.edu",
        "title": "Full-Stack TypeScript Bootcamp",
        "certificate_number": "VOL-2026-21045",
        "issuer_name": "Vertex Open Learning (Synthetic Demo)",
        "course_name": "Full-Stack TypeScript Bootcamp",
        "issue_date": "2026-09-18",
        "expiry_date": None,
        "verification_url": "https://verify.vertex-open.campus360.example/VOL-2026-21045",
        "scenario": "LIKELY_VALID",
        "run_ai": True,
        "faculty_decision": None,
    },
    {
        "key": "demo-cert-06",
        "email": "student2@campus360.edu",
        "title": "Signal Processing with Python",
        "certificate_number": "VOL-2026-21890",
        "issuer_name": "Vertex Open Learning (Synthetic Demo)",
        "course_name": "Signal Processing with Python",
        "issue_date": "2026-08-29",
        "expiry_date": None,
        "verification_url": "https://verify.vertex-open.campus360.example/VOL-2026-21890",
        "scenario": "LIKELY_VALID",
        "run_ai": True,
        "faculty_decision": None,
    },
    {
        "key": "demo-cert-07",
        "email": "student3@campus360.edu",
        "title": "Container Orchestration Essentials",
        "certificate_number": "VOL-2026-22411",
        "issuer_name": "Vertex Open Learning (Synthetic Demo)",
        "course_name": "Container Orchestration Essentials",
        "issue_date": "2026-10-12",
        "expiry_date": None,
        "verification_url": "https://verify.vertex-open.campus360.example/VOL-2026-22411",
        "scenario": "LIKELY_VALID",
        "run_ai": True,
        "faculty_decision": None,
    },
    # --- 3 MANUAL_REVIEW ---
    {
        "key": "demo-cert-08",
        "email": "student@campus360.edu",
        "title": "Network Security Analyst",
        "certificate_number": "KSL-2026-60421",
        "issuer_name": "Kestrel Security Labs (Synthetic Demo)",
        "course_name": "Network Security Analyst",
        "issue_date": "2026-07-04",
        "expiry_date": "2028-07-04",
        "verification_url": "https://portal.kestrel-security.campus360.example/check/KSL-2026-60421",
        "scenario": "MANUAL_REVIEW_CAPTCHA",
        "run_ai": True,
        "faculty_decision": ("info_requested", "Portal requires login/CAPTCHA; please upload issuer email confirmation."),
    },
    {
        "key": "demo-cert-09",
        "email": "student2@campus360.edu",
        "title": "Wireless IoT Workshop Certificate",
        "certificate_number": None,  # Missing ID
        "issuer_name": "Meridian Data Guild (Synthetic Demo)",
        "course_name": "Wireless IoT Workshop",
        "issue_date": "2026-06-15",
        "expiry_date": None,
        "verification_url": None,
        "scenario": "MANUAL_REVIEW_MISSING_ID",
        "run_ai": True,
        "faculty_decision": None,
    },
    {
        "key": "demo-cert-10",
        "email": "student3@campus360.edu",
        "title": "Autonomous Navigation Summer School",
        "certificate_number": "HRC-2026-00918",  # Not in mock registry
        "issuer_name": "Helios Robotics Council (Synthetic Demo)",
        "course_name": "Autonomous Navigation Summer School",
        "issue_date": "2026-05-25",
        "expiry_date": None,
        "verification_url": "https://registry.helios-robotics.campus360.example/records/HRC-2026-00918",
        "scenario": "MANUAL_REVIEW_NOT_FOUND",
        "run_ai": True,
        "faculty_decision": None,
    },
    # --- 3 SUSPICIOUS ---
    {
        "key": "demo-cert-11",
        "email": "student3@campus360.edu",
        "title": "Cyber Defense Fundamentals",
        "certificate_number": "NTI-2026-99104",  # Registry belongs to Siddharth Rao!
        "issuer_name": "Novara Technical Institute (Synthetic Demo)",
        "course_name": "Cyber Defense Fundamentals",
        "issue_date": "2026-05-11",
        "expiry_date": None,
        "verification_url": "https://verify.novara-tech.campus360.example/records/NTI-2026-99104",
        "scenario": "SUSPICIOUS_NAME_MISMATCH",
        "producer": "Adobe Photoshop PDF Export 2026",
        "run_ai": True,
        "faculty_decision": ("rejected", "Registry holder name conflicts with submitted student profile."),
    },
    {
        "key": "demo-cert-12",
        "email": "student2@campus360.edu",
        "title": "DevOps Pipeline Automation",
        "certificate_number": "ACA-2026-44002",  # Revoked + holder mismatch!
        "issuer_name": "Astra Cloud Academy (Synthetic Demo)",
        "course_name": "DevOps Pipeline Automation",
        "issue_date": "2026-06-18",
        "expiry_date": None,
        "verification_url": "https://lookalike-astra-verify.example/check/ACA-2026-44002",  # Domain mismatch!
        "scenario": "SUSPICIOUS_DOMAIN_REVOKED",
        "producer": "Canva PDF Export",
        "run_ai": True,
        "faculty_decision": None,
    },
    {
        "key": "demo-cert-13",
        "email": "student@campus360.edu",
        "title": "Advanced Quantum Systems Badge",
        "certificate_number": "FAKE-99999",
        "issuer_name": "Novara Technical Institute (Synthetic Demo)",
        "course_name": "Advanced Quantum Systems",
        "issue_date": "2027-03-01",  # Future date!
        "expiry_date": "2026-01-01",  # Expiry before issue!
        "verification_url": "https://unofficial-badge-site.example/FAKE-99999",
        "scenario": "SUSPICIOUS_DATES_ID",
        "run_ai": True,
        "faculty_decision": None,
    },
    # --- 2 UNVERIFIABLE ---
    {
        "key": "demo-cert-14",
        "email": "student2@campus360.edu",
        "title": "UI Typography & Accessibility Studio",
        "certificate_number": "SDF-2026-1120",
        "issuer_name": "Solstice Design Forum (Synthetic Demo)",
        "course_name": "UI Typography & Accessibility Studio",
        "issue_date": "2026-04-10",
        "expiry_date": None,
        "verification_url": None,
        "scenario": "UNVERIFIABLE_NO_PORTAL",
        "run_ai": True,
        "faculty_decision": None,
    },
    {
        "key": "demo-cert-15",
        "email": "student@campus360.edu",
        "title": "Regional Coding Hackathon Participation",
        "certificate_number": "RCH-2026-042",
        "issuer_name": "Local Student Tech Collective",
        "course_name": "Regional Coding Hackathon 2026",
        "issue_date": "2026-03-22",
        "expiry_date": None,
        "verification_url": "https://unreachable.campus360.example/verify/RCH-2026-042",
        "scenario": "MANUAL_REVIEW_UNREACHABLE_QR",
        "run_ai": True,
        "faculty_decision": None,
    },
    # --- 1 PENDING (ready for live hackathon batch verification demo!) ---
    {
        "key": "demo-cert-16",
        "email": "student@campus360.edu",
        "title": "Systems Reliability Workshop (Ready to Verify)",
        "certificate_number": "VOL-2026-33018",
        "issuer_name": "Vertex Open Learning (Synthetic Demo)",
        "course_name": "Systems Reliability Workshop",
        "issue_date": "2026-11-01",
        "expiry_date": None,
        "verification_url": "https://verify.vertex-open.campus360.example/VOL-2026-33018",
        "scenario": "PENDING_BATCH_DEMO",
        "run_ai": False,
        "faculty_decision": None,
    },
]


def seed_certificate_demo_data(db: Session) -> None:
    """Idempotently seed synthetic issuers and 16 demo certificates with real PDF files."""
    for iss_data in DEMO_ISSUERS:
        if db.get(CertificateIssuer, str(iss_data["id"])) is None:
            db.add(
                CertificateIssuer(
                    id=str(iss_data["id"]),
                    name=str(iss_data["name"]),
                    short_name=str(iss_data["short_name"]),
                    official_website=str(iss_data["official_website"]),
                    verification_portal_url=str(iss_data["verification_portal_url"])
                    if iss_data.get("verification_portal_url")
                    else None,
                    trusted_domains=list(iss_data["trusted_domains"]),  # type: ignore[arg-type]
                    verification_methods=list(iss_data["verification_methods"]),  # type: ignore[arg-type]
                    supports_public_verification=bool(iss_data["supports_public_verification"]),
                    is_synthetic_demo=True,
                    is_active=True,
                    notes=str(iss_data["notes"]),
                )
            )
    db.commit()

    users_by_email = {u.email: u for u in db.scalars(select(User)).all()}
    faculty = users_by_email.get("faculty@campus360.edu")
    existing_keys = {
        c.id: c
        for c in db.scalars(select(StudentCertificate).where(StudentCertificate.is_demo_seed.is_(True))).all()
    }
    upload_root = get_certificate_upload_root()

    for spec in DEMO_CERTIFICATES:
        cert_id = str(spec["key"])
        if cert_id in existing_keys:
            continue
        student = users_by_email.get(str(spec["email"]))
        if student is None:
            continue

        v_url = str(spec["verification_url"]) if spec.get("verification_url") else None
        pdf_bytes = build_minimal_certificate_pdf(
            title=str(spec["title"]),
            student_name=student.name,
            certificate_id=str(spec["certificate_number"] or "NOT-SPECIFIED"),
            issuer=str(spec["issuer_name"]),
            course_name=str(spec["course_name"]),
            issue_date=str(spec["issue_date"]),
            expiry_date=str(spec["expiry_date"]) if spec.get("expiry_date") else None,
            signatory="Dr. Demo Registrar (Synthetic)",
            verification_url=v_url,
            qr_payload=v_url,  # Real scannable QR code embedded when verification URL exists; omitted for No-QR scenarios!
            producer=str(spec.get("producer") or "Campus360 Synthetic Demo Generator"),
        )
        stored_name = f"seed_{cert_id}.pdf"
        dest = (upload_root / stored_name).resolve()
        dest.relative_to(upload_root)
        dest.write_bytes(pdf_bytes)

        cert = StudentCertificate(
            id=cert_id,
            student_id=student.id,
            student_name=student.name,
            student_roll_number=student.roll_number,
            title=str(spec["title"]),
            certificate_number=str(spec["certificate_number"]) if spec.get("certificate_number") else None,
            issuing_organization=str(spec["issuer_name"]),
            course_name=str(spec["course_name"]),
            issue_date=str(spec["issue_date"]),
            expiry_date=str(spec["expiry_date"]) if spec.get("expiry_date") else None,
            verification_url=v_url,
            original_filename=f"{cert_id}.pdf",
            stored_filename=stored_name,
            content_type="application/pdf",
            file_size_bytes=len(pdf_bytes),
            sha256_hash=compute_sha256(pdf_bytes),
            ai_classification=None if bool(spec.get("run_ai")) else CertificateClassification.PENDING,
            is_demo_seed=True,
            demo_scenario=str(spec["scenario"]),
        )
        db.add(cert)
        db.add(
            CertificateAuditLog(
                certificate_id=cert.id,
                actor_id=student.id,
                actor_role=student.role.value,
                action="certificate_uploaded",
                detail=f"Seeded synthetic demo certificate '{cert.title}' ({cert.demo_scenario}).",
                metadata_json={"demo_seed": True},
            )
        )
        db.commit()
        db.refresh(cert)

        if bool(spec.get("run_ai")):
            verify_single_certificate(
                db,
                cert,
                actor_id=faculty.id if faculty else None,
                actor_role="system",
                mode_override="mock",
            )

        decision_spec = spec.get("faculty_decision")
        if decision_spec and faculty is not None:
            dec_val, dec_comment = decision_spec  # type: ignore[misc]
            status_enum = FacultyReviewStatus(dec_val)
            cert.faculty_status = status_enum
            cert.faculty_feedback = str(dec_comment)
            cert.reviewed_by = faculty.id
            db.add(
                FacultyCertificateDecision(
                    certificate_id=cert.id,
                    faculty_id=faculty.id,
                    faculty_name=faculty.name,
                    decision=status_enum,
                    comment=str(dec_comment),
                    ai_classification_at_decision=cert.ai_classification.value if cert.ai_classification else None,
                )
            )
            db.add(
                CertificateAuditLog(
                    certificate_id=cert.id,
                    actor_id=faculty.id,
                    actor_role=faculty.role.value,
                    action=f"faculty_{dec_val}",
                    detail=str(dec_comment),
                    metadata_json={"demo_seed": True},
                )
            )
            db.commit()


def reset_certificate_demo_data(db: Session, actor_id: str, actor_role: str) -> dict[str, int]:
    """Delete ONLY synthetic demo-seeded certificates (preserving real student uploads) and re-seed."""
    demo_certs = list(
        db.scalars(select(StudentCertificate).where(StudentCertificate.is_demo_seed.is_(True))).all()
    )
    removed = len(demo_certs)
    for cert in demo_certs:
        delete_certificate_file(cert.stored_filename)
        db.delete(cert)
    db.commit()

    seed_certificate_demo_data(db)
    reseeded = db.query(StudentCertificate).filter(StudentCertificate.is_demo_seed.is_(True)).count()

    db.add(
        CertificateAuditLog(
            certificate_id=None,
            actor_id=actor_id,
            actor_role=actor_role,
            action="demo_data_reset",
            detail=f"Reset synthetic demo certificates: removed {removed}, re-seeded {reseeded}.",
            metadata_json={"removed": removed, "reseeded": reseeded},
        )
    )
    db.commit()
    return {"removed": removed, "reseeded": reseeded}
