import os

os.environ["SEED_DEMO_DATA"] = "true"
os.environ["SECRET_KEY"] = "test-secret-key-for-campus360-qr-certs"
os.environ["DATABASE_URL"] = "sqlite:///./test_qr_certificates.db"
os.environ["CERTIFICATE_VERIFICATION_MODE"] = "mock"
os.environ["CERTIFICATE_UPLOAD_DIR"] = "storage/test_qr_certificates_tmp"

from io import BytesIO
from pathlib import Path
import shutil
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
import httpx
from PIL import Image
import pytest

from app.core.db import Base, SessionLocal, engine
from app.main import app
from app.models.certificates import CertificateIssuer
from app.services.certificate_comparison import compare_certificate_fields
from app.services.certificate_storage import (
    UnsafeUrlError,
    build_minimal_certificate_pdf,
    build_qr_png_bytes,
    get_certificate_upload_root,
)
from app.services.issuer_verification import (
    GenericPublicWebIssuerAdapter,
    safe_https_fetch,
    validate_https_safe_url,
)
from app.services.qr_extraction import extract_qr_codes_from_certificate
from app.services.seed import seed_demo_users
from app.services.seed_certificates import seed_certificate_demo_data


@pytest.fixture(scope="module", autouse=True)
def setup_qr_db():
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
    if os.path.exists("test_qr_certificates.db"):
        os.remove("test_qr_certificates.db")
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


def test_real_qr_decoding_from_png_jpg_and_embedded_pdf(tmp_path: Path):
    payload = "https://verify.novara-tech.campus360.example/records/NTI-2026-88412"

    # 1. PNG
    png_path = tmp_path / "cert.png"
    png_path.write_bytes(build_qr_png_bytes(payload))
    res_png = extract_qr_codes_from_certificate(png_path, "image/png")
    assert res_png["qr_detected"] is True
    assert res_png["primary_qr_url"] == payload
    assert res_png["qr_codes"][0]["is_https"] is True

    # 2. JPG
    jpg_buf = BytesIO()
    with Image.open(BytesIO(build_qr_png_bytes(payload))) as img:
        img.convert("RGB").save(jpg_buf, format="JPEG", quality=95)
    jpg_path = tmp_path / "cert.jpg"
    jpg_path.write_bytes(jpg_buf.getvalue())
    res_jpg = extract_qr_codes_from_certificate(jpg_path, "image/jpeg")
    assert res_jpg["qr_detected"] is True
    assert res_jpg["primary_qr_url"] == payload

    # 3. Embedded PDF page rendered via pypdfium2 and decoded by OpenCV
    pdf_path = tmp_path / "cert.pdf"
    pdf_path.write_bytes(
        build_minimal_certificate_pdf(
            title="Applied ML Foundations",
            student_name="Aarav Sharma",
            certificate_id="NTI-2026-88412",
            issuer="Novara Technical Institute (Synthetic Demo)",
            course_name="Applied Machine Learning Foundations",
            issue_date="2026-08-14",
            verification_url=payload,
            qr_payload=payload,
        )
    )
    res_pdf = extract_qr_codes_from_certificate(pdf_path, "application/pdf")
    assert res_pdf["qr_detected"] is True
    assert res_pdf["primary_qr_url"] == payload
    assert res_pdf["pages_scanned"] == 1


def test_https_only_and_redirect_hop_ssrf_protection():
    # Plain HTTP, localhost, private IP, metadata IP rejected
    for bad in (
        "http://example.com/verify",
        "https://localhost/verify",
        "https://127.0.0.1/verify",
        "https://169.254.169.254/latest/meta-data",
        "https://user:pass@example.com/verify",
    ):
        with pytest.raises(UnsafeUrlError):
            validate_https_safe_url(bad, resolve_dns=False)

    # Redirect hop to internal IP / HTTP must be rejected
    fake_redirect = httpx.Response(
        302,
        headers={"location": "http://127.0.0.1:8000/internal"},
        request=httpx.Request("GET", "https://8.8.8.8/start"),
    )
    mock_client = MagicMock()
    mock_client.__enter__.return_value.get.return_value = fake_redirect
    with patch("app.services.issuer_verification.httpx.Client", return_value=mock_client):
        with patch("app.services.issuer_verification.validate_https_safe_url") as mock_val:
            mock_val.side_effect = lambda u, resolve_dns=True: (
                (_ for _ in ()).throw(UnsafeUrlError("HTTP/loopback blocked"))
                if u.startswith("http://") or "127.0.0.1" in u
                else u
            )
            with pytest.raises(UnsafeUrlError):
                safe_https_fetch("https://verify.example.com/start")


def test_field_comparison_normalizes_harmless_diffs_and_flags_mismatches():
    ok = compare_certificate_fields(
        submitted={
            "holder_name": "  aarav   SHARMA ",
            "certificate_id": " nti-2026-88412 ",
            "issuing_organization": "Novara Technical Institute (Synthetic Demo)",
            "course_title": "Applied Machine Learning Foundations!",
            "issue_date": "14/08/2026",
            "expiry_date": "2029-08-14",
        },
        official={
            "holder_name": "Aarav Sharma",
            "certificate_id": "NTI-2026-88412",
            "issuing_organization": "Novara Technical Institute (Synthetic Demo)",
            "course_title": "Applied Machine Learning Foundations",
            "issue_date": "2026-08-14",
            "expiry_date": None,  # Not published by issuer -> N/A, not mismatch
        },
    )
    assert ok["all_critical_match"] is True
    assert ok["mismatches"] == []

    bad = compare_certificate_fields(
        submitted={
            "holder_name": "Rohan Verma",
            "certificate_id": "NTI-2026-99104",
            "issuing_organization": "Novara Technical Institute (Synthetic Demo)",
            "course_title": "Cyber Defense Fundamentals",
            "issue_date": "2026-05-11",
        },
        official={
            "holder_name": "Siddharth Rao",
            "certificate_id": "NTI-2026-99104",
            "issuing_organization": "Novara Technical Institute (Synthetic Demo)",
            "course_title": "Cyber Defense Fundamentals",
            "issue_date": "2026-05-11",
        },
    )
    assert bad["all_critical_match"] is False
    assert len(bad["critical_mismatches"]) == 1
    assert "Rohan Verma" in bad["critical_mismatches"][0]


def test_exact_four_outcome_decision_engine_and_banners():
    fac = _login("faculty@campus360.edu", "Faculty@123")
    st = _login("student@campus360.edu", "Student@123")

    # 1. VERIFIED (real QR decoded from demo-cert-01 PDF)
    v1 = client.get("/api/certificates/demo-cert-01/verification", headers=st).json()
    assert v1["ai_classification"] == "VERIFIED"
    assert v1["qr_verification_url"] == "https://verify.novara-tech.campus360.example/records/NTI-2026-88412"
    assert v1["latest_verification"]["qr_url"] == v1["qr_verification_url"]
    assert v1["latest_verification"]["decoded_qr_json"][0]["raw_content"] == v1["qr_verification_url"]
    assert "OFFICIALLY VERIFIED" in v1["latest_verification"]["status_banner"]

    # 2. SUSPECTED_FRAUD (valid QR + mismatched holder name)
    v11 = client.get("/api/faculty/certificates/demo-cert-11/verification", headers=fac).json()
    assert v11["ai_classification"] == "SUSPECTED_FRAUD"
    assert "WARNING" in v11["latest_verification"]["status_banner"]
    assert len(v11["latest_verification"]["mismatches_json"]) >= 1

    # 2b. SUSPECTED_FRAUD (revoked certificate)
    v12 = client.get("/api/faculty/certificates/demo-cert-12/verification", headers=fac).json()
    assert v12["ai_classification"] == "SUSPECTED_FRAUD"
    assert "WARNING" in v12["latest_verification"]["status_banner"]

    # 3. MANUAL_REVIEW — Missing QR code (never fraud!)
    v9 = client.get("/api/faculty/certificates/demo-cert-09/verification", headers=fac).json()
    assert v9["ai_classification"] == "MANUAL_REVIEW"
    assert v9["latest_verification"]["decoded_qr_json"] == []
    assert "MANUAL REVIEW REQUIRED" in v9["latest_verification"]["status_banner"]

    # 3b. MANUAL_REVIEW — Unreachable URL (never fraud!)
    v15 = client.get("/api/faculty/certificates/demo-cert-15/verification", headers=fac).json()
    assert v15["ai_classification"] == "MANUAL_REVIEW"
    assert "MANUAL REVIEW REQUIRED" in v15["latest_verification"]["status_banner"]

    # 4. PENDING — Unprocessed demo-cert-16
    v16 = client.get("/api/faculty/certificates/demo-cert-16/verification", headers=fac).json()
    assert v16["ai_status"] == "pending"
    assert v16["ai_classification"] == "PENDING"
    assert "PENDING VERIFICATION" in v16["status_banner"]


def test_live_generic_adapter_json_and_captcha_detection():
    issuer = CertificateIssuer(
        id="real-test",
        name="Example Accredited Institute",
        short_name="EAI",
        official_website="https://verify.accredited.example",
        verification_portal_url="https://verify.accredited.example/check",
        trusted_domains=["verify.accredited.example"],
        verification_methods=["json_api"],
        supports_public_verification=True,
        is_synthetic_demo=False,
    )
    adapter = GenericPublicWebIssuerAdapter()

    # Valid JSON API response
    json_resp = httpx.Response(
        200,
        headers={"content-type": "application/json"},
        json={
            "holder_name": "Aarav Sharma",
            "certificate_id": "EAI-101",
            "course_title": "Systems Engineering",
            "issue_date": "2026-09-01",
            "status": "valid",
        },
        request=httpx.Request("GET", "https://verify.accredited.example/check/EAI-101"),
    )
    with patch("app.services.issuer_verification.safe_https_fetch") as mock_fetch:
        mock_fetch.return_value = (
            json_resp,
            "https://verify.accredited.example/check/EAI-101",
            ["https://verify.accredited.example/check/EAI-101"],
        )
        res = adapter.verify(
            certificate_number="EAI-101",
            student_name="Aarav Sharma",
            course_name="Systems Engineering",
            issue_date="2026-09-01",
            expiry_date=None,
            verification_url="https://verify.accredited.example/check/EAI-101",
            issuer=issuer,
        )
        assert res.is_simulated is False
        assert res.record_found is True
        assert res.record_revoked is False
        assert res.issuer_data["holder_name"] == "Aarav Sharma"

    # CAPTCHA HTML page must return portal_restricted (no bypass!)
    captcha_resp = httpx.Response(
        200,
        headers={"content-type": "text/html"},
        text="<html><body>Please complete reCAPTCHA to verify you are human.</body></html>",
        request=httpx.Request("GET", "https://verify.accredited.example/check/EAI-102"),
    )
    with patch("app.services.issuer_verification.safe_https_fetch") as mock_fetch:
        mock_fetch.return_value = (
            captcha_resp,
            "https://verify.accredited.example/check/EAI-102",
            ["https://verify.accredited.example/check/EAI-102"],
        )
        res_cap = adapter.verify(
            certificate_number="EAI-102",
            student_name="Aarav Sharma",
            course_name="Systems Engineering",
            issue_date="2026-09-01",
            expiry_date=None,
            verification_url="https://verify.accredited.example/check/EAI-102",
            issuer=issuer,
        )
        assert res_cap.portal_restricted is True
        assert res_cap.record_found is False


def test_student_resubmit_and_faculty_manual_review_alias():
    st = _login("student@campus360.edu", "Student@123")
    fac = _login("faculty@campus360.edu", "Faculty@123")

    # demo-cert-08 has faculty_status == info_requested for student@campus360.edu
    corrected_pdf = build_minimal_certificate_pdf(
        title="Network Security Analyst (Corrected)",
        student_name="Aarav Sharma",
        certificate_id="NTI-2026-88412",
        issuer="Novara Technical Institute (Synthetic Demo)",
        course_name="Applied Machine Learning Foundations",
        issue_date="2026-08-14",
        verification_url="https://verify.novara-tech.campus360.example/records/NTI-2026-88412",
        qr_payload="https://verify.novara-tech.campus360.example/records/NTI-2026-88412",
    )
    resub = client.post(
        "/api/certificates/demo-cert-08/resubmit",
        headers=st,
        files={"file": ("corrected.pdf", corrected_pdf, "application/pdf")},
    )
    assert resub.status_code == 201
    new_id = resub.json()["id"]
    assert resub.json()["resubmitted_from_id"] == "demo-cert-08"
    assert resub.json()["attempt_number"] == 2
    assert resub.json()["ai_classification"] == "PENDING"

    # Faculty manual-review alias works
    mr = client.post(
        f"/api/faculty/certificates/{new_id}/manual-review",
        headers=fac,
        json={"comment": "Checking QR scan manually."},
    )
    assert mr.status_code == 200
    assert mr.json()["faculty_status"] == "manual_verification"

    # Verify demo-cert-01 cannot be resubmitted (already approved)
    assert (
        client.post(
            "/api/certificates/demo-cert-01/resubmit",
            headers=st,
            files={"file": ("corrected.pdf", corrected_pdf, "application/pdf")},
        ).status_code
        == 409
    )

    # Clean up resubmitted cert
    assert client.delete(f"/api/certificates/{new_id}", headers=st).status_code == 200
