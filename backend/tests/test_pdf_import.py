import hashlib
import json
import os

os.environ["DATABASE_URL"] = "sqlite:///./test_pdf_import.db"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["SECRET_KEY"] = "test-secret-key-for-campus360-pdf-import"

from fastapi.testclient import TestClient
import numpy as np
import pytest
from sqlalchemy import func, select

from app.core.config import settings
from app.core.db import Base, SessionLocal, engine
from app.core.rate_limit import limiter
from app.main import app
from app.models.academics import (
    Assignment,
    AttendanceRecord,
    CampusEvent,
    Notice,
    TimetableEntry,
)
from app.models.campus import Document, Service
from app.models.user import AuditLog, User
from app.services.embeddings import EMBEDDING_DIM, set_embedder
from app.services.faiss_store import faiss_store
from app.services.pdf_import import set_import_llm_provider
from app.services.retrieval import set_reranker
from app.services.seed import seed_demo_users
from app.services.seed_academics import seed_academics_data
from app.services.seed_campus import seed_campus_data


def _build_minimal_pdf(text: str) -> bytes:
    """Create a valid single-page PDF containing extractable text without external deps."""
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 12 Tf 72 720 Td ({escaped}) Tj ET".encode("latin-1", errors="replace")
    objs = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(stream)} >> stream\n".encode("ascii") + stream + b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for obj in objs:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    return bytes(out)


def _fake_embed(texts: list[str]) -> np.ndarray:
    vecs = np.zeros((len(texts), EMBEDDING_DIM), dtype=np.float32)
    for row, text in enumerate(texts):
        for token in text.lower().split():
            h = int(hashlib.md5(token.encode("utf-8")).hexdigest(), 16)
            vecs[row, h % EMBEDDING_DIM] += 1.0
    return vecs


def _fake_rerank(query: str, texts: list[str]) -> list[float]:
    q_words = {w for w in query.lower().split() if len(w) > 3}
    return [2.0 if len(q_words & set(t.lower().split())) >= 1 else -8.0 for t in texts]


@pytest.fixture(scope="module", autouse=True)
def setup_db(tmp_path_factory):
    tmp_dir = tmp_path_factory.mktemp("faiss_pdf_import")
    faiss_store.index_path = tmp_dir / "faiss.index"
    faiss_store.mapping_path = tmp_dir / "faiss_mapping.json"
    set_embedder(_fake_embed)
    set_reranker(_fake_rerank)

    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_users(db)
        seed_campus_data(db)
        seed_academics_data(db)
        faiss_store.load_or_rebuild(db)
    finally:
        db.close()

    yield

    set_import_llm_provider(None)
    set_embedder(None)
    set_reranker(None)
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists("test_pdf_import.db"):
        os.remove("test_pdf_import.db")


@pytest.fixture(autouse=True)
def reset_hooks():
    limiter.reset()
    set_import_llm_provider(None)
    yield
    set_import_llm_provider(None)


client = TestClient(app)


def _login(email: str, password: str) -> dict[str, str]:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def _sample_llm_payload() -> dict:
    return {
        "notices": [
            {
                "title": "Winter Tech Symposium Circular",
                "body": "All CSE students must register for the Winter Tech Symposium by Dec 28.",
                "target_role": None,
                "target_section": "CSE-3A",
                "priority": "normal",
            }
        ],
        "timetable_entries": [
            {
                "section": "CSE-3A",
                "day_of_week": "Mon",
                "period": "6",
                "subject_code": "CS301",
                "faculty_name": "Dr. Kavita Rao",
                "room": "academic-room-101",
            },
            {
                "section": "CSE-3A",
                "day_of_week": "Tue",
                "period": "6",
                "subject_code": "UNKNOWN999",
                "faculty_name": "Dr. Kavita Rao",
                "room": "academic-room-101",
            },
        ],
        "attendance_records": [
            {
                "student_roll": "23CSE3A01",
                "subject_code": "CS302",
                "classes_held": 10,
                "classes_attended": 8,
            },
            {
                "student_roll": "99FAKE00",
                "subject_code": "CS302",
                "classes_held": 10,
                "classes_attended": 5,
            },
        ],
        "events": [
            {
                "title": "Winter Tech Symposium",
                "description": "Annual department technical symposium.",
                "date": "2026-12-28",
                "venue": "Main Auditorium",
            },
            {
                "title": "Bad Date Event",
                "description": "Should trigger warning.",
                "date": "not-a-date",
                "venue": "Quad",
            },
        ],
        "assignments": [
            {
                "title": "Symposium Report",
                "subject_code": "CS301",
                "due_date": "2026-12-30",
                "description": "Submit 2-page reflection report.",
            }
        ],
        "services": [
            {
                "name": "Symposium Pass Desk",
                "office_name": "Academic Office",
                "description": "Collect symposium participant badges.",
                "required_documents": ["College ID Card"],
            }
        ],
    }


def test_role_gates_student_and_faculty_get_403():
    pdf_bytes = _build_minimal_pdf("Campus360 circular notice")
    for email, pw in [
        ("student@campus360.edu", "Student@123"),
        ("faculty@campus360.edu", "Faculty@123"),
    ]:
        h = _login(email, pw)
        r_prev = client.post(
            "/api/management/import/pdf",
            files={"file": ("circular.pdf", pdf_bytes, "application/pdf")},
            headers=h,
        )
        assert r_prev.status_code == 403

        r_conf = client.post(
            "/api/management/import/confirm",
            json={
                "filename": "circular.pdf",
                "title": "Blocked",
                "category": "Circular",
                "doc_date": "2026-12-19",
                "extracted_text": "Blocked",
                "data": {},
            },
            headers=h,
        )
        assert r_conf.status_code == 403


def test_preview_requires_llm_key_503():
    orig_gem, orig_groq = settings.gemini_api_key, settings.groq_api_key
    settings.gemini_api_key = None
    settings.groq_api_key = None
    try:
        mgmt_h = _login("management@campus360.edu", "Management@123")
        pdf_bytes = _build_minimal_pdf("Winter Tech Symposium circular text")
        resp = client.post(
            "/api/management/import/pdf",
            files={"file": ("symposium.pdf", pdf_bytes, "application/pdf")},
            headers=mgmt_h,
        )
        assert resp.status_code == 503
        assert "GEMINI_API_KEY or GROQ_API_KEY" in resp.json()["detail"]
    finally:
        settings.gemini_api_key = orig_gem
        settings.groq_api_key = orig_groq


def test_preview_writes_nothing_and_confirm_writes_audit_rag_and_idempotent_reimport():
    mgmt_h = _login("management@campus360.edu", "Management@123")
    admin_h = _login("admin@campus360.edu", "Admin@123")
    student_h = _login("student@campus360.edu", "Student@123")

    set_import_llm_provider(lambda _prompt: json.dumps(_sample_llm_payload()))
    pdf_bytes = _build_minimal_pdf(
        "Winter Tech Symposium Circular on 2026-12-28 at Main Auditorium for CS301."
    )

    db = SessionLocal()
    try:
        before_counts = {
            "notices": db.scalar(select(func.count()).select_from(Notice)),
            "tt": db.scalar(select(func.count()).select_from(TimetableEntry)),
            "events": db.scalar(select(func.count()).select_from(CampusEvent)),
            "assign": db.scalar(select(func.count()).select_from(Assignment)),
            "svc": db.scalar(select(func.count()).select_from(Service)),
            "docs": db.scalar(select(func.count()).select_from(Document)),
            "users": db.scalar(select(func.count()).select_from(User)),
        }
    finally:
        db.close()

    # 1. Preview
    prev_resp = client.post(
        "/api/management/import/pdf",
        files={"file": ("winter_symposium.pdf", pdf_bytes, "application/pdf")},
        data={"title": "Winter Symposium Circular", "category": "Events", "doc_date": "2026-12-19"},
        headers=mgmt_h,
    )
    assert prev_resp.status_code == 200
    preview = prev_resp.json()
    assert preview["counts"]["notices"] == 1
    assert preview["counts"]["timetable_entries"] == 2
    assert preview["counts"]["attendance_records"] == 2
    assert any("UNKNOWN999" in w for w in preview["warnings"])
    assert any("99FAKE00" in w for w in preview["warnings"])
    assert any("not-a-date" in w for w in preview["warnings"])

    # Preview MUST write nothing to DB
    db = SessionLocal()
    try:
        assert db.scalar(select(func.count()).select_from(Notice)) == before_counts["notices"]
        assert db.scalar(select(func.count()).select_from(TimetableEntry)) == before_counts["tt"]
        assert db.scalar(select(func.count()).select_from(CampusEvent)) == before_counts["events"]
        assert db.scalar(select(func.count()).select_from(Assignment)) == before_counts["assign"]
        assert db.scalar(select(func.count()).select_from(Service)) == before_counts["svc"]
        assert db.scalar(select(func.count()).select_from(Document)) == before_counts["docs"]
    finally:
        db.close()

    # 2. Confirm
    confirm_payload = {
        "import_id": preview["import_id"],
        "filename": preview["filename"],
        "title": preview["title"],
        "category": preview["category"],
        "doc_date": preview["doc_date"],
        "extracted_text": preview["extracted_text"],
        "data": preview["data"],
    }
    conf_resp = client.post(
        "/api/management/import/confirm",
        json=confirm_payload,
        headers=mgmt_h,
    )
    assert conf_resp.status_code == 200
    conf = conf_resp.json()
    assert conf["chunks_indexed"] >= 1
    assert conf["written_counts"]["notices"] == 1
    assert conf["written_counts"]["timetable_entries"] == 1
    assert conf["written_counts"]["attendance_records"] == 1
    assert conf["written_counts"]["events"] == 1
    assert conf["written_counts"]["assignments"] == 1
    assert conf["written_counts"]["services"] == 1

    # Verify unknown student was NOT invented, and student attendance for CS302 became 8/10
    db = SessionLocal()
    try:
        assert db.scalar(select(func.count()).select_from(User)) == before_counts["users"]
        student = db.scalar(select(User).where(User.roll_number == "23CSE3A01"))
        cs302_recs = db.scalars(
            select(AttendanceRecord).where(
                AttendanceRecord.student_id == student.id,
                AttendanceRecord.course_id == "cs302",
            )
        ).all()
        assert len(cs302_recs) == 10
        assert sum(1 for r in cs302_recs if r.present) == 8

        after_counts = {
            "notices": db.scalar(select(func.count()).select_from(Notice)),
            "tt": db.scalar(select(func.count()).select_from(TimetableEntry)),
            "events": db.scalar(select(func.count()).select_from(CampusEvent)),
            "assign": db.scalar(select(func.count()).select_from(Assignment)),
            "svc": db.scalar(select(func.count()).select_from(Service)),
            "docs": db.scalar(select(func.count()).select_from(Document)),
        }
        assert after_counts["notices"] == before_counts["notices"] + 1
        assert after_counts["tt"] == before_counts["tt"] + 1
        assert after_counts["events"] == before_counts["events"] + 1
        assert after_counts["assign"] == before_counts["assign"] + 1
        assert after_counts["svc"] == before_counts["svc"] + 1
        assert after_counts["docs"] == before_counts["docs"] + 1
    finally:
        db.close()

    # Audit log recorded
    logs = client.get("/api/admin/audit-logs", headers=admin_h).json()
    assert any(l["action"] == "pdf_import_confirmed" and "winter_symposium.pdf" in (l["detail"] or "") for l in logs)

    # Assistant can cite the newly ingested PDF
    ask_resp = client.post(
        "/api/assistant/ask",
        json={"question": "When is the Winter Tech Symposium?"},
        headers=student_h,
    )
    assert ask_resp.status_code == 200
    assert any(c["title"] == "Winter Symposium Circular" for c in ask_resp.json()["citations"])

    # 3. Re-import same PDF -> zero duplicates
    prev_resp2 = client.post(
        "/api/management/import/pdf",
        files={"file": ("winter_symposium.pdf", pdf_bytes, "application/pdf")},
        data={"title": "Winter Symposium Circular", "category": "Events", "doc_date": "2026-12-19"},
        headers=mgmt_h,
    )
    assert prev_resp2.status_code == 200
    p2 = prev_resp2.json()
    conf_resp2 = client.post(
        "/api/management/import/confirm",
        json={
            "import_id": p2["import_id"],
            "filename": p2["filename"],
            "title": p2["title"],
            "category": p2["category"],
            "doc_date": p2["doc_date"],
            "extracted_text": p2["extracted_text"],
            "data": p2["data"],
        },
        headers=mgmt_h,
    )
    assert conf_resp2.status_code == 200

    db = SessionLocal()
    try:
        assert db.scalar(select(func.count()).select_from(Notice)) == after_counts["notices"]
        assert db.scalar(select(func.count()).select_from(TimetableEntry)) == after_counts["tt"]
        assert db.scalar(select(func.count()).select_from(CampusEvent)) == after_counts["events"]
        assert db.scalar(select(func.count()).select_from(Assignment)) == after_counts["assign"]
        assert db.scalar(select(func.count()).select_from(Service)) == after_counts["svc"]
        assert db.scalar(select(func.count()).select_from(Document)) == after_counts["docs"]
    finally:
        db.close()
