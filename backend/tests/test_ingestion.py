import hashlib
import os
from pathlib import Path

os.environ["DATABASE_URL"] = "sqlite:///./test_ingestion.db"
os.environ["SEED_DEMO_DATA"] = "true"

from fastapi.testclient import TestClient
import numpy as np
import pytest
from sqlalchemy import func, select

from app.core.db import Base, SessionLocal, engine
from app.core.rate_limit import limiter
from app.main import app
from app.models.campus import Document, DocumentChunk
from app.services.chunking import chunk_document
from app.services.embeddings import EMBEDDING_DIM, set_embedder
from app.services.faiss_store import FaissStore, faiss_store
from app.services.ingestion import ingest_all_documents, ingest_document
from app.services.seed import seed_demo_users
from app.services.seed_campus import seed_campus_data


def fake_embed(texts: list[str]) -> np.ndarray:
    """Deterministic bag-of-words hashing embedder (384-dim) for offline tests."""
    vecs = np.zeros((len(texts), EMBEDDING_DIM), dtype=np.float32)
    for row, text in enumerate(texts):
        for token in text.lower().split():
            h = int(hashlib.md5(token.encode("utf-8")).hexdigest(), 16)
            vecs[row, h % EMBEDDING_DIM] += 1.0
    return vecs


@pytest.fixture(scope="module", autouse=True)
def setup_test_db(tmp_path_factory):
    tmp_dir = tmp_path_factory.mktemp("faiss_test")
    faiss_store.index_path = tmp_dir / "faiss.index"
    faiss_store.mapping_path = tmp_dir / "faiss_mapping.json"
    set_embedder(fake_embed)

    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_users(db)
        seed_campus_data(db)
        faiss_store.load_or_rebuild(db)
        ingest_all_documents(db)
    finally:
        db.close()

    yield

    set_embedder(None)
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists("test_ingestion.db"):
        os.remove("test_ingestion.db")


@pytest.fixture(autouse=True)
def reset_rate_limiter():
    limiter.reset()
    yield


client = TestClient(app)


def _login_headers(email: str, password: str) -> dict[str, str]:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_chunker_splits_long_doc_with_overlap_and_headings() -> None:
    long_para = " ".join(["campus"] * 500)  # ~3500 chars
    md = f"# Main Policy\n## Section A\n{long_para}\n## Section B\nShort section."
    chunks = chunk_document("Test Doc", md, max_chars=2000, overlap_chars=320)
    assert len(chunks) >= 3
    assert chunks[0].heading == "Test Doc > Main Policy > Section A"
    assert chunks[-1].heading == "Test Doc > Main Policy > Section B"


def test_ingest_seeded_docs_and_idempotency() -> None:
    db = SessionLocal()
    try:
        chunk_count_1 = db.scalar(select(func.count(DocumentChunk.id)))
        assert chunk_count_1 >= 20
        assert faiss_store.total == chunk_count_1

        doc = db.scalar(select(Document).limit(1))
        assert doc is not None
        ingest_document(db, doc)
        chunk_count_2 = db.scalar(select(func.count(DocumentChunk.id)))
        assert chunk_count_2 == chunk_count_1
        assert faiss_store.total == chunk_count_1
    finally:
        db.close()


def test_upload_txt_management_and_rbac_and_validation() -> None:
    mgmt = _login_headers("management@campus360.edu", "Management@123")
    student = _login_headers("student@campus360.edu", "Student@123")

    r_student = client.post(
        "/api/documents/upload",
        headers=student,
        files={"file": ("note.txt", b"Hello campus", "text/plain")},
        data={"title": "Student Upload", "category": "General", "doc_date": "2026-12-18"},
    )
    assert r_student.status_code == 403

    r_exe = client.post(
        "/api/documents/upload",
        headers=mgmt,
        files={"file": ("bad.exe", b"MZ...", "application/octet-stream")},
        data={"title": "Bad File", "category": "General", "doc_date": "2026-12-18"},
    )
    assert r_exe.status_code == 422

    r_ok = client.post(
        "/api/documents/upload",
        headers=mgmt,
        files={"file": ("circular.txt", b"New scholarship deadline is Dec 31.", "text/plain")},
        data={"title": "Uploaded Circular", "category": "Finance", "doc_date": "2026-12-18"},
    )
    assert r_ok.status_code == 201
    data = r_ok.json()
    assert data["chunk_count"] > 0
    assert data["indexed"] is True


def test_delete_document_removes_chunks_and_shrinks_index() -> None:
    admin = _login_headers("admin@campus360.edu", "Admin@123")
    r_up = client.post(
        "/api/documents/upload",
        headers=admin,
        files={"file": ("temp.txt", b"Temporary notice to be deleted.", "text/plain")},
        data={"title": "Temp Delete Doc", "category": "General", "doc_date": "2026-12-18"},
    )
    assert r_up.status_code == 201
    doc_id = r_up.json()["id"]
    before_total = faiss_store.total

    r_del = client.delete(f"/api/documents/{doc_id}", headers=admin)
    assert r_del.status_code == 200
    assert r_del.json()["index_total"] < before_total


def test_faiss_persist_reload_and_search() -> None:
    faiss_store.save()
    reloaded = FaissStore(index_path=faiss_store.index_path, mapping_path=faiss_store.mapping_path)
    assert reloaded.load() is True
    assert reloaded.total == faiss_store.total

    q_vec = fake_embed(["Bonafide Certificate Issuance Guidelines"])[0]
    norm = np.linalg.norm(q_vec)
    if norm > 0:
        q_vec = q_vec / norm
    hits = reloaded.search(q_vec, top_k=3)
    assert len(hits) > 0

    db = SessionLocal()
    try:
        top_chunk = db.get(DocumentChunk, hits[0][0])
        assert top_chunk is not None
        assert "bonafide" in (top_chunk.heading + " " + top_chunk.content).lower()
    finally:
        db.close()
