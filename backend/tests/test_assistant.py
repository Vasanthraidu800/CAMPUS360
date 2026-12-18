import hashlib
import os

os.environ["DATABASE_URL"] = "sqlite:///./test_assistant.db"
os.environ["SEED_DEMO_DATA"] = "true"

from fastapi.testclient import TestClient
import numpy as np
import pytest

from app.core.db import Base, SessionLocal, engine
from app.core.rate_limit import limiter
from app.main import app
from app.services.embeddings import EMBEDDING_DIM, set_embedder
from app.services.faiss_store import faiss_store
from app.services.generation import set_llm_provider
from app.services.ingestion import ingest_all_documents
from app.services.retrieval import reciprocal_rank_fusion, set_reranker
from app.services.seed import seed_demo_users
from app.services.seed_campus import seed_campus_data


def fake_embed(texts: list[str]) -> np.ndarray:
    vecs = np.zeros((len(texts), EMBEDDING_DIM), dtype=np.float32)
    for row, text in enumerate(texts):
        for token in text.lower().split():
            h = int(hashlib.md5(token.encode("utf-8")).hexdigest(), 16)
            vecs[row, h % EMBEDDING_DIM] += 1.0
    return vecs


def fake_rerank(query: str, texts: list[str]) -> list[float]:
    q_words = {w for w in query.lower().split() if len(w) > 3}
    scores: list[float] = []
    for t in texts:
        t_words = {w for w in t.lower().split() if len(w) > 3}
        overlap = len(q_words & t_words)
        scores.append(2.0 if overlap >= 2 else -8.0)
    return scores


@pytest.fixture(scope="module", autouse=True)
def setup_test_db(tmp_path_factory):
    tmp_dir = tmp_path_factory.mktemp("faiss_ask")
    faiss_store.index_path = tmp_dir / "faiss.index"
    faiss_store.mapping_path = tmp_dir / "faiss_mapping.json"
    set_embedder(fake_embed)
    set_reranker(fake_rerank)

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
    set_reranker(None)
    set_llm_provider(None)
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists("test_assistant.db"):
        os.remove("test_assistant.db")


@pytest.fixture(autouse=True)
def reset_state():
    limiter.reset()
    set_llm_provider(None)
    yield


client = TestClient(app)


def _student_headers() -> dict[str, str]:
    resp = client.post(
        "/api/auth/login",
        json={"email": "student@campus360.edu", "password": "Student@123"},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_ask_unauthenticated_returns_401() -> None:
    r = client.post("/api/assistant/ask", json={"question": "How do I get a bonafide?"})
    assert r.status_code == 401


def test_ask_bonafide_returns_citation_office_and_navigate_to() -> None:
    set_llm_provider(lambda prompt: "Apply at the Academic Office with your ID card [Bonafide Certificate Issuance Guidelines, 2026-12-04].")
    headers = _student_headers()
    r = client.post(
        "/api/assistant/ask",
        headers=headers,
        json={"question": "How do I apply for a bonafide certificate?"},
    )
    assert r.status_code == 200
    data = r.json()
    assert data["abstained"] is False
    assert data["navigate_to"] == "admin-office-101"
    assert data["office"]["name"] == "Academic Office"
    assert len(data["citations"]) >= 1
    assert data["citations"][0]["date"] == "2026-12-04"


def test_ask_out_of_scope_abstains_with_office_redirect() -> None:
    headers = _student_headers()
    r = client.post(
        "/api/assistant/ask",
        headers=headers,
        json={"question": "What is the capital city of Brazil?"},
    )
    assert r.status_code == 200
    data = r.json()
    assert data["abstained"] is True
    assert data["citations"] == []
    assert data["office"] is not None
    assert data["navigate_to"] is not None


def test_ask_extractive_fallback_without_api_keys() -> None:
    headers = _student_headers()
    r = client.post(
        "/api/assistant/ask",
        headers=headers,
        json={"question": "What is the minimum attendance percentage required?"},
    )
    assert r.status_code == 200
    data = r.json()
    assert data["abstained"] is False
    assert "75%" in data["answer"]
    assert len(data["citations"]) >= 1


def test_rrf_fusion_unit() -> None:
    dense = ["doc_a", "doc_b", "doc_c"]
    bm25 = ["doc_c", "doc_d", "doc_b"]
    fused = reciprocal_rank_fusion(dense, bm25, k=60)
    top_ids = [cid for cid, _ in fused[:2]]
    assert set(top_ids) == {"doc_b", "doc_c"}
