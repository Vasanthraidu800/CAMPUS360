import json
import os
from pathlib import Path
import statistics
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

os.environ["DATABASE_URL"] = "sqlite:///./eval_rag.db"
os.environ["SEED_DEMO_DATA"] = "true"

from app.core.config import settings
from app.core.db import Base, SessionLocal, engine
from app.services.faiss_store import faiss_store
from app.services.generation import answer_question
from app.services.ingestion import ingest_all_documents
from app.services.retrieval import retrieve_candidates
from app.services.seed import seed_demo_users
from app.services.seed_campus import seed_campus_data

ROOT = Path(__file__).resolve().parents[2]
EVAL_PATH = ROOT / "data" / "eval_questions.json"
REPORT_PATH = ROOT / "docs" / "EVAL_REPORT.json"


def main() -> None:
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_users(db)
        seed_campus_data(db)
        faiss_store.load_or_rebuild(db)
        ingest_all_documents(db)

        questions = json.loads(EVAL_PATH.read_text(encoding="utf-8"))
        mode = (
            "gemini"
            if settings.gemini_api_key
            else ("groq" if settings.groq_api_key else "extractive_fallback")
        )

        recall_hits = 0
        answerable_total = 0
        answer_correct = 0
        citation_correct = 0
        abstain_correct = 0
        overall_correct = 0
        latencies: list[int] = []
        details = []

        for item in questions:
            q = item["question"]
            expected_doc = item["expected_doc"]
            key_facts = item["key_facts"]
            should_abstain = item["should_abstain"]

            cands = retrieve_candidates(db, q)
            res = answer_question(db, q)
            latencies.append(res.latency_ms)

            if not should_abstain:
                answerable_total += 1
                retrieved_titles = [c.doc_title for c in cands]
                if expected_doc in retrieved_titles:
                    recall_hits += 1
                ans_lower = res.answer.lower()
                facts_ok = (not res.abstained) and all(f.lower() in ans_lower for f in key_facts)
                cite_ok = any(c.title == expected_doc for c in res.citations)
                if facts_ok:
                    answer_correct += 1
                if cite_ok:
                    citation_correct += 1
                if facts_ok and cite_ok:
                    overall_correct += 1
            else:
                if res.abstained:
                    abstain_correct += 1
                    overall_correct += 1

            details.append(
                {
                    "question": q,
                    "should_abstain": should_abstain,
                    "abstained": res.abstained,
                    "top_score": round(cands[0].rerank_score, 3) if cands else None,
                    "latency_ms": res.latency_ms,
                }
            )

        lat_sorted = sorted(latencies)
        p50 = statistics.median(lat_sorted)
        p95 = lat_sorted[int(0.95 * (len(lat_sorted) - 1))]
        traps_total = len(questions) - answerable_total

        summary = {
            "generation_mode": mode,
            "abstain_threshold": settings.rag_abstain_threshold,
            "total_questions": len(questions),
            "recall_at_5": round(recall_hits / answerable_total, 3),
            "answer_correctness": round(answer_correct / answerable_total, 3),
            "citation_accuracy": round(citation_correct / answerable_total, 3),
            "abstention_correctness": round(abstain_correct / traps_total, 3),
            "overall_correct_or_abstain": round(overall_correct / len(questions), 3),
            "p50_latency_ms": p50,
            "p95_latency_ms": p95,
            "details": details,
        }
        REPORT_PATH.write_text(json.dumps(summary, indent=2), encoding="utf-8")

        print("=== RAG EVAL SUMMARY ===")
        print(f"Mode: {mode} | Threshold: {settings.rag_abstain_threshold}")
        print(f"Recall@5:              {summary['recall_at_5']:.1%}")
        print(f"Answer Correctness:    {summary['answer_correctness']:.1%}")
        print(f"Citation Accuracy:     {summary['citation_accuracy']:.1%}")
        print(f"Abstention Correct:    {summary['abstention_correctness']:.1%}")
        print(f"Overall (R2.3 >=85%):  {summary['overall_correct_or_abstain']:.1%}")
        print(f"Latency p50 / p95:     {p50} ms / {p95} ms")
    finally:
        db.close()
        engine.dispose()
        if os.path.exists("eval_rag.db"):
            os.remove("eval_rag.db")


if __name__ == "__main__":
    main()
