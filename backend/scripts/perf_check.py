import os
from pathlib import Path
import statistics
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

os.environ["DATABASE_URL"] = "sqlite:///./perf_check.db"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["ASK_RATE_LIMIT"] = "1000/minute"
os.environ["LOGIN_RATE_LIMIT"] = "1000/minute"

from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.db import Base, SessionLocal, engine
from app.core.rate_limit import limiter
from app.main import app
from app.services.faiss_store import faiss_store
from app.services.ingestion import ingest_all_documents
from app.services.seed import seed_demo_users
from app.services.seed_academics import seed_academics_data
from app.services.seed_campus import seed_campus_data

ROOT = Path(__file__).resolve().parents[2]
PERF_OUT = ROOT / "docs" / "perf.txt"


def _percentile(values: list[float], pct: float) -> float:
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((pct / 100.0) * (len(ordered) - 1)))))
    return ordered[idx]


def _measure(fn, iterations: int = 20) -> tuple[float, float]:
    # Warm-up
    fn()
    timings_ms: list[float] = []
    for _ in range(iterations):
        t0 = time.perf_counter()
        fn()
        timings_ms.append((time.perf_counter() - t0) * 1000.0)
    return statistics.median(timings_ms), _percentile(timings_ms, 95)


def main() -> None:
    # Force extractive fallback mode (no external API keys)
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
    client = TestClient(app)
    login = client.post(
        "/api/auth/login",
        json={"email": "student@campus360.edu", "password": "Student@123"},
    )
    assert login.status_code == 200, login.text
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    benchmarks = [
        (
            "POST /api/navigation/route",
            lambda: client.post(
                "/api/navigation/route",
                json={
                    "source_id": "admin-entrance-g1",
                    "destination_id": "placement-cell-301",
                    "accessible": True,
                },
                headers=headers,
            ),
            1000.0,
        ),
        (
            "POST /api/assistant/ask (fallback)",
            lambda: client.post(
                "/api/assistant/ask",
                json={"question": "How do I apply for a Bonafide Certificate?"},
                headers=headers,
            ),
            5000.0,
        ),
        (
            "GET /api/attendance/me",
            lambda: client.get("/api/attendance/me", headers=headers),
            None,
        ),
        (
            "GET /api/notices",
            lambda: client.get("/api/notices", headers=headers),
            None,
        ),
    ]

    lines = [
        "Campus360 Performance Benchmark (in-process TestClient, 20 iterations + warm-up)",
        "-" * 82,
        f"{'Endpoint':<38} {'p50 (ms)':>10} {'p95 (ms)':>10} {'Target':>10} {'Status':>8}",
        "-" * 82,
    ]

    for name, fn, target_ms in benchmarks:
        def checked():
            resp = fn()
            assert resp.status_code == 200, f"{name} failed: {resp.status_code} {resp.text}"
        p50, p95 = _measure(checked, iterations=20)
        if target_ms is None:
            target_str = "-"
            status_str = "INFO"
        else:
            target_str = f"<{int(target_ms)}ms"
            status_str = "PASS" if p95 < target_ms else "FAIL"
        lines.append(f"{name:<38} {p50:>10.2f} {p95:>10.2f} {target_str:>10} {status_str:>8}")

    report = "\n".join(lines) + "\n"
    PERF_OUT.write_text(report, encoding="utf-8")
    print(report)

    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists("perf_check.db"):
        os.remove("perf_check.db")


if __name__ == "__main__":
    main()
