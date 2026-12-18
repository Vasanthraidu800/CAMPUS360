# Campus360 R2 — Full Hybrid RAG Spec (9 pts, checked MC-2 Sat 11 AM)

No lowballing. This is a real, complete RAG pipeline, built to be
explainable by its owner in viva and demonstrable live.

## Pipeline
1. **Ingestion** — Admin/management uploads PDF/TXT/MD (notices, academic
   calendar, syllabus, FAQs, service guides). Parse text, keep metadata:
   title, source, document date, category, responsible office, contact.
2. **Chunking** — Heading-aware recursive split, ~500 tokens, 80 overlap.
   Each chunk stores doc_id, chunk index, heading path, full metadata.
3. **Embeddings** — sentence-transformers `all-MiniLM-L6-v2` (384-dim),
   run locally, batched. Model downloaded/cached at setup, baked into
   Docker image so venue Wi-Fi can't kill it.
4. **Vector store** — PostgreSQL + pgvector, HNSW index on chunk embeddings.
   Same DB as the rest of the app; one `docker compose up`.
5. **Hybrid retrieval** — Dense cosine search (pgvector) + sparse BM25
   (Postgres tsvector or rank_bm25) in parallel, fused via Reciprocal
   Rank Fusion. Dense catches meaning ("marks memo correction"), sparse
   catches exact terms ("bonafide", fee amounts, dates).
6. **Reranking** — Cross-encoder `ms-marco-MiniLM-L-6-v2` rescores
   top-20 fused candidates → final top-5 chunks.
7. **Grounded generation** — Gemini/Groq with a strict prompt: answer
   ONLY from the provided chunks; every factual claim carries an inline
   citation [document title, date]; if chunks don't contain the answer,
   say so. Structured JSON out: {answer, citations[], confidence,
   office_redirect, navigate_to}.
8. **Abstention** — Calibrated score threshold on reranked results.
   Below threshold → "I don't know" + redirect to the right office with
   contact details (requirement R2.4). Never guess.
9. **Action hook** — If the answer names an office/service, response
   includes navigate_to node id → frontend "Navigate there" opens R1 route.

## Admin surface (proves it's real)
- Document list: title, date, category, chunk count, indexed status
- Upload → watch parse/chunk/embed/index complete → ask about it live
- Delete/reindex a document
- Chunk viewer for any document

## Evaluation (requirement R2.3: ≥85% on 30 questions, rest abstain)
- 30-question test set written BEFORE tuning, covering: exam dates, fee
  deadlines, bonafide/documents, office timings, syllabus, calendar,
  plus 5 out-of-scope traps that must abstain/redirect.
- Harness script reports: recall@5, answer correctness, citation
  accuracy, abstention correctness, p50/p95 latency (target <5 s).
- Report page/JSON shown in demo at MC-2 and final.

## Fallbacks (insurance, not the product)
- LLM API unreachable → extractive answer assembled from top chunks with
  citations still shown. Demo never dies on Wi-Fi.
- Embedding model is local, so retrieval itself never needs internet.

## Owner must be able to explain in viva
Why hybrid beats dense-only; what RRF does; why chunk size/overlap;
how the abstention threshold was calibrated; where citations come from;
what happens on a brand-new uploaded notice, step by step.
