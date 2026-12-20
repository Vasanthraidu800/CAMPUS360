# RAG Evaluation — fresh run 2026-12-20

Mode: **extractive_fallback** (no Gemini/Groq key in this environment;
results are labelled as fallback, not LLM mode).
Command: `cd backend && .venv/bin/python scripts/eval_rag.py`
Raw data: `docs/EVAL_REPORT.json`, questions: `data/eval_questions.json`.

| Metric | Result |
|---|---|
| Total questions | 30 (25 answerable, 5 should-abstain) |
| Correct factual answers | 25/25 |
| Incorrect factual answers | 0 |
| Correct abstentions | 5/5 |
| Incorrect abstentions | 0 |
| Answer accuracy (answerable only) | 100% |
| Citation accuracy | 100% |
| Recall@5 | 100% |
| Overall correct-or-abstain | 100% (target ≥85%) |
| Latency p50 / p95 | 1054 ms / 1392 ms (target <5s) |

Caveat: the 30-question set is team-built against the seeded synthetic
documents; a mentor may probe with unseen questions. Abstention threshold
-4.0 is what protects against fabricated answers there.
