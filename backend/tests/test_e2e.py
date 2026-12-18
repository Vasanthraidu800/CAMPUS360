import hashlib
import os
import re

os.environ["DATABASE_URL"] = "sqlite:///./test_e2e.db"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["SECRET_KEY"] = "test-secret-key-for-campus360-e2e"

from fastapi.testclient import TestClient
import numpy as np
import pytest

from app.core.config import settings
from app.core.db import Base, SessionLocal, engine
from app.core.rate_limit import limiter
from app.main import app
from app.services.embeddings import EMBEDDING_DIM, set_embedder
from app.services.faiss_store import faiss_store
from app.services.generation import set_llm_provider
from app.services.ingestion import ingest_all_documents
from app.services.retrieval import set_reranker
from app.services.seed import seed_demo_users
from app.services.seed_academics import seed_academics_data
from app.services.seed_campus import seed_campus_data


def _offline_embed(texts: list[str]) -> np.ndarray:
    vecs = np.zeros((len(texts), EMBEDDING_DIM), dtype=np.float32)
    for row, text in enumerate(texts):
        for token in text.lower().split():
            h = int(hashlib.md5(token.encode("utf-8")).hexdigest(), 16)
            vecs[row, h % EMBEDDING_DIM] += 1.0
    return vecs


def _offline_rerank(query: str, texts: list[str]) -> list[float]:
    q_words = {w for w in re.findall(r"[a-z0-9]+", query.lower()) if len(w) > 3}
    scores: list[float] = []
    for t in texts:
        t_words = {w for w in re.findall(r"[a-z0-9]+", t.lower()) if len(w) > 3}
        scores.append(2.0 if len(q_words & t_words) >= 2 else -8.0)
    return scores


@pytest.fixture(scope="module", autouse=True)
def setup_e2e_db(tmp_path_factory):
    tmp_dir = tmp_path_factory.mktemp("faiss_e2e")
    faiss_store.index_path = tmp_dir / "faiss.index"
    faiss_store.mapping_path = tmp_dir / "faiss_mapping.json"
    set_embedder(_offline_embed)
    set_reranker(_offline_rerank)
    set_llm_provider(None)

    orig_gemini, orig_groq, orig_llm = (
        settings.gemini_api_key,
        settings.groq_api_key,
        settings.llm_api_key,
    )
    settings.gemini_api_key = None
    settings.groq_api_key = None
    settings.llm_api_key = None

    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_users(db)
        seed_campus_data(db)
        seed_academics_data(db)
        faiss_store.load_or_rebuild(db)
        ingest_all_documents(db)
    finally:
        db.close()

    limiter.reset()
    yield

    settings.gemini_api_key = orig_gemini
    settings.groq_api_key = orig_groq
    settings.llm_api_key = orig_llm
    set_embedder(None)
    set_reranker(None)
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists("test_e2e.db"):
        os.remove("test_e2e.db")


client = TestClient(app)


def test_signature_demo_end_to_end_flow():
    # 1. Login as demo student
    login_resp = client.post(
        "/api/auth/login",
        json={"email": "student@campus360.edu", "password": "Student@123"},
    )
    assert login_resp.status_code == 200
    headers = {"Authorization": f"Bearer {login_resp.json()['access_token']}"}

    # 2. Ask assistant the bonafide question (offline extractive fallback)
    ask_resp = client.post(
        "/api/assistant/ask",
        json={"question": "How do I get a Bonafide Certificate?"},
        headers=headers,
    )
    assert ask_resp.status_code == 200
    ask_data = ask_resp.json()
    assert ask_data["abstained"] is False
    assert len(ask_data["citations"]) >= 1
    assert ask_data["office"] is not None
    assert ask_data["navigate_to"] == "admin-office-101"

    # 3. Resolve QR start point and request accessible route to navigate_to
    qr_resp = client.get("/api/navigation/qr/QR-ACADEMIC-ENTRANCE", headers=headers)
    assert qr_resp.status_code == 200
    source_id = qr_resp.json()["node"]["id"]

    route_resp = client.post(
        "/api/navigation/route",
        json={
            "source_id": source_id,
            "destination_id": ask_data["navigate_to"],
            "accessible": True,
        },
        headers=headers,
    )
    assert route_resp.status_code == 200
    route_data = route_resp.json()
    assert route_data["accessible"] is True
    assert not any("stairs" in nid for nid in route_data["path"])
    assert not any("stairs" in s["instruction"].lower() for s in route_data["steps"])

    # 4. GET attendance and assert low-attendance alert present
    att_resp = client.get("/api/attendance/me", headers=headers)
    assert att_resp.status_code == 200
    att_data = att_resp.json()
    assert att_data["low_attendance_alert"] is True
    assert len(att_data["alerts"]) >= 1

    # 5. GET notices
    notices_resp = client.get("/api/notices", headers=headers)
    assert notices_resp.status_code == 200
    assert len(notices_resp.json()) >= 5
