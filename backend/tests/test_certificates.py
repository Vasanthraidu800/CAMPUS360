import os

os.environ["SEED_DEMO_DATA"] = "true"
os.environ["SECRET_KEY"] = "test-secret-key-for-campus360-certificates"
os.environ["DATABASE_URL"] = "sqlite:///./test_certificates.db"
os.environ["CERTIFICATE_VERIFICATION_MODE"] = "mock"
os.environ["CERTIFICATE_UPLOAD_DIR"] = "storage/test_certificates_tmp"

from io import BytesIO
import shutil

from PIL import Image
import pytest
from fastapi.testclient import TestClient

from app.core.db import Base, SessionLocal, engine
from app.main import app
from app.models.certificates import (
    CertificateClassification,
    FacultyReviewStatus,
    StudentCertificate,
)
from app.services.certificate_storage import (
    UnsafeUrlError,
    build_minimal_certificate_pdf,
    get_certificate_upload_root,
    resolve_certificate_file,
    validate_safe_external_url,
)
from app.services.seed import seed_demo_users
from app.services.seed_certificates import seed_certificate_demo_data


@pytest.fixture(scope="module", autouse=True)
def setup_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_users(db)
        seed_certificate_demo_data(db)
    finally:
        db.close()
    yield
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists("test_certificates.db"):
        os.remove("test_certificates.db")
    upload_root = get_certificate_upload_root()
    if upload_root.exists():
        shutil.rmtree(upload_root, ignore_errors=True)


client = TestClient(app)
_TOKENS: dict[str, dict[str, str]] = {}


def _login(email: str, password: str) -> dict[str, str]:
    if email not in _TOKENS:
        resp = client.post("/api/auth/login", json={"email": email, "password": password})
        assert resp.status_code == 200
        _TOKENS[email] = {"Authorization": f"Bearer {resp.json()['access_token']}"}
    return _TOKENS[email]


def _make_png_bytes() -> bytes:
    buf = BytesIO()
    img = Image.new("RGB", (600, 400), color=(240, 244, 250))
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_seeded_16_demo_certificates_cover_all_four_outcomes():
    fac = _login("faculty@campus360.edu", "Faculty@123")
    stats = client.get("/api/faculty/certificates/statistics", headers=fac)
    assert stats.status_code == 200
    body = stats.json()
    assert body["is_demo_mode"] is True
    assert body["total_submitted"] == 16
    assert body["officially_verified"] >= 1
    assert body["suspected_fraud"] >= 1
    assert body["manual_review_required"] >= 1
    assert body["pending_verification"] >= 1


def test_rbac_blocks_students_from_faculty_and_admin_endpoints():
    st = _login("student@campus360.edu", "Student@123")
    assert client.get("/api/faculty/certificates", headers=st).status_code == 403
    assert client.get("/api/faculty/certificates/statistics", headers=st).status_code == 403
    assert client.post("/api/faculty/certificates/demo-cert-01/approve", json={"comment": "hi"}, headers=st).status_code == 403
    assert client.post("/api/faculty/certificates/batch-verify", json={"certificate_ids": ["demo-cert-16"]}, headers=st).status_code == 403
    assert client.post("/api/admin/certificates/reset-demo", headers=st).status_code == 403

    # Cross-student privacy check: student2 cannot read or delete student1's certificate
    st2 = _login("student2@campus360.edu", "Student@123")
    assert client.get("/api/certificates/demo-cert-01", headers=st2).status_code == 403
    assert client.get("/api/certificates/demo-cert-01/file", headers=st2).status_code == 403
    assert client.delete("/api/certificates/demo-cert-16", headers=st2).status_code == 403

    # Unauthenticated file preview blocked
    assert client.get("/api/certificates/demo-cert-01/file").status_code == 401


def test_upload_validation_magic_bytes_duplicate_and_ocr_fallback():
    st = _login("student@campus360.edu", "Student@123")
    fac = _login("faculty@campus360.edu", "Faculty@123")

    # Spoofed PDF magic bytes rejected
    spoof = client.post(
        "/api/certificates/upload",
        headers=st,
        files=[("files", ("fake.pdf", b"MZ-NOT-A-PDF", "application/pdf"))],
    )
    assert spoof.status_code == 400

    # Unsupported extension rejected
    exe = client.post(
        "/api/certificates/upload",
        headers=st,
        files=[("files", ("malware.exe", b"abc", "application/octet-stream"))],
    )
    assert exe.status_code == 400

    # Valid PNG upload triggers honest OCR fallback when tesseract isn't installed
    png_bytes = _make_png_bytes()
    up_png = client.post(
        "/api/certificates/upload",
        headers=st,
        files=[("files", ("scan.png", png_bytes, "image/png"))],
        data={
            "title": "Scanned Workshop Cert",
            "certificate_number": "VOL-2026-88001",
            "issuing_organization": "Vertex Open Learning (Synthetic Demo)",
            "issue_date": "2026-10-10",
        },
    )
    assert up_png.status_code == 201
    cert_id = up_png.json()["items"][0]["certificate"]["id"]

    ver = client.post(f"/api/faculty/certificates/{cert_id}/verify", headers=fac)
    assert ver.status_code == 200
    assert ver.json()["is_simulated"] is True
    assert ver.json()["latest_verification"]["extracted_json"]["extraction_method"].startswith("pillow")

    # Exact duplicate by same student blocked with 409
    dup = client.post(
        "/api/certificates/upload",
        headers=st,
        files=[("files", ("scan_copy.png", png_bytes, "image/png"))],
    )
    assert dup.status_code == 409

    # Valid PDF upload with real selectable text extraction & preview header check
    pdf_bytes = build_minimal_certificate_pdf(
        title="Python Systems Mastery",
        student_name="Aarav Sharma",
        certificate_id="NTI-2026-88412",
        issuer="Novara Technical Institute (Synthetic Demo)",
        course_name="Applied Machine Learning Foundations",
        issue_date="2026-08-14",
        verification_url="https://verify.novara-tech.campus360.example/records/NTI-2026-88412",
    )
    up_pdf = client.post(
        "/api/certificates/upload",
        headers=st,
        files=[("files", ("nti_cert.pdf", pdf_bytes, "application/pdf"))],
        data={"title": "Test PDF Upload"},
    )
    assert up_pdf.status_code == 201
    pdf_id = up_pdf.json()["items"][0]["certificate"]["id"]

    file_resp = client.get(f"/api/certificates/{pdf_id}/file", headers=st)
    assert file_resp.status_code == 200
    assert file_resp.headers.get("x-content-type-options") == "nosniff"
    assert file_resp.content.startswith(b"%PDF-")

    # Faculty verifies extracted PDF text -> VERIFIED (simulated)
    ver_pdf = client.post(f"/api/faculty/certificates/{pdf_id}/verify", headers=fac)
    assert ver_pdf.status_code == 200
    assert ver_pdf.json()["ai_classification"] == "VERIFIED"
    assert "NTI-2026-88412" in (ver_pdf.json()["latest_verification"]["extracted_json"]["raw_text_preview"] or "")

    # Student can delete own pending cert
    assert client.delete(f"/api/certificates/{pdf_id}", headers=st).status_code == 200
    assert client.delete(f"/api/certificates/{cert_id}", headers=st).status_code == 200


def test_ssrf_and_path_traversal_protections():
    assert resolve_certificate_file("../../etc/passwd") is None
    with pytest.raises(UnsafeUrlError):
        validate_safe_external_url("http://127.0.0.1:8000/secret", resolve_dns=False)
    with pytest.raises(UnsafeUrlError):
        validate_safe_external_url("http://169.254.169.254/latest/meta-data", resolve_dns=False)
    with pytest.raises(UnsafeUrlError):
        validate_safe_external_url("file:///etc/passwd", resolve_dns=False)
    assert validate_safe_external_url("https://example.com/verify", resolve_dns=False) == "https://example.com/verify"


def test_suspected_fraud_and_manual_review_captcha_scenarios():
    fac = _login("faculty@campus360.edu", "Faculty@123")
    # CAPTCHA/login portal -> MANUAL_REVIEW
    captcha_cert = client.get("/api/faculty/certificates/demo-cert-08", headers=fac).json()
    assert captcha_cert["ai_classification"] == CertificateClassification.MANUAL_REVIEW.value
    assert any(r["code"] == "PORTAL_AUTH_OR_CAPTCHA" for r in captcha_cert["latest_verification"]["risk_indicators_json"])

    # Registry name mismatch + Photoshop metadata -> SUSPECTED_FRAUD
    susp = client.get("/api/faculty/certificates/demo-cert-11", headers=fac).json()
    assert susp["ai_classification"] == CertificateClassification.SUSPECTED_FRAUD.value
    codes = {r["code"] for r in susp["latest_verification"]["risk_indicators_json"]}
    assert "OFFICIAL_FIELD_MISMATCH" in codes
    assert "METADATA_REVIEW_NOTE" in codes

    # Domain mismatch + revoked issuer record -> SUSPECTED_FRAUD
    dom = client.get("/api/faculty/certificates/demo-cert-12", headers=fac).json()
    assert dom["ai_classification"] == CertificateClassification.SUSPECTED_FRAUD.value
    dom_codes = {r["code"] for r in dom["latest_verification"]["risk_indicators_json"]}
    assert "UNTRUSTED_DOMAIN" in dom_codes
    assert "CERTIFICATE_REVOKED" in dom_codes


def test_faculty_decisions_require_comments_and_create_audit_logs():
    fac = _login("faculty@campus360.edu", "Faculty@123")
    st = _login("student@campus360.edu", "Student@123")

    # Reject without comment -> 422
    assert client.post("/api/faculty/certificates/demo-cert-16/reject", json={"comment": ""}, headers=fac).status_code == 422
    assert client.post("/api/faculty/certificates/demo-cert-16/request-information", json={"comment": "no"}, headers=fac).status_code == 422

    # Approve demo-cert-02
    app_resp = client.post(
        "/api/faculty/certificates/demo-cert-02/approve",
        json={"comment": "Matched official simulated registry."},
        headers=fac,
    )
    assert app_resp.status_code == 200
    assert app_resp.json()["faculty_status"] == FacultyReviewStatus.approved.value

    # Approved certificate cannot be deleted by student
    assert client.delete("/api/certificates/demo-cert-02", headers=st).status_code == 409

    # Audit log captures decision
    audit = client.get("/api/faculty/certificates/demo-cert-02/audit", headers=fac)
    assert audit.status_code == 200
    assert any(a["action"] == "faculty_approved" for a in audit.json())


def test_batch_verify_does_not_auto_approve_and_reports_missing_ids():
    fac = _login("faculty@campus360.edu", "Faculty@123")
    resp = client.post(
        "/api/faculty/certificates/batch-verify",
        json={"certificate_ids": ["demo-cert-16", "does-not-exist-id"]},
        headers=fac,
    )
    assert resp.status_code == 202
    job_id = resp.json()["id"]

    # TestClient executes FastAPI BackgroundTasks synchronously before returning
    job = client.get(f"/api/faculty/certificates/batch-jobs/{job_id}", headers=fac)
    assert job.status_code == 200
    data = job.json()
    assert data["total_count"] == 2
    assert data["processed_count"] == 2
    assert data["success_count"] == 1
    assert data["failure_count"] == 1
    assert data["status"] == "partial_failure"

    # Must NEVER auto-approve; pending indexing -> MANUAL_REVIEW
    cert16 = client.get("/api/faculty/certificates/demo-cert-16", headers=fac).json()
    assert cert16["ai_status"] == "completed"
    assert cert16["ai_classification"] == "MANUAL_REVIEW"
    assert cert16["faculty_status"] == "pending"


def test_admin_demo_reset_preserves_student_uploads():
    st = _login("student@campus360.edu", "Student@123")
    adm = _login("admin@campus360.edu", "Admin@123")
    fac = _login("faculty@campus360.edu", "Faculty@123")

    # Upload non-demo student cert
    pdf_bytes = build_minimal_certificate_pdf(
        title="Student Custom Upload",
        student_name="Aarav Sharma",
        certificate_id="CUSTOM-12345",
        issuer="Local Club",
        course_name="Custom Workshop",
        issue_date="2026-10-01",
    )
    up = client.post(
        "/api/certificates/upload",
        headers=st,
        files=[("files", ("custom.pdf", pdf_bytes, "application/pdf"))],
    )
    assert up.status_code == 201
    custom_id = up.json()["items"][0]["certificate"]["id"]

    # Faculty cannot reset demo data (admin only!)
    assert client.post("/api/admin/certificates/reset-demo", headers=fac).status_code == 403

    # Admin resets demo data cleanly
    reset = client.post("/api/admin/certificates/reset-demo", headers=adm)
    assert reset.status_code == 200
    assert reset.json()["reseeded"] == 16

    # Non-demo student upload is preserved!
    db = SessionLocal()
    try:
        assert db.get(StudentCertificate, custom_id) is not None
    finally:
        db.close()

    assert client.delete(f"/api/certificates/{custom_id}", headers=st).status_code == 200
