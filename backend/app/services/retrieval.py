from dataclasses import dataclass
from typing import Callable

from fastembed.rerank.cross_encoder import TextCrossEncoder
from rank_bm25 import BM25Okapi
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.campus import Document, DocumentChunk, DocumentStatus
from app.models.user import User, UserRole
from app.services.academics import is_user_targeted
from app.services.embeddings import MODEL_CACHE_DIR, embed_texts
from app.services.faiss_store import FaissStore, faiss_store

RERANK_MODEL = "Xenova/ms-marco-MiniLM-L-6-v2"
_reranker: TextCrossEncoder | None = None
_custom_reranker: Callable[[str, list[str]], list[float]] | None = None


def set_reranker(fn: Callable[[str, list[str]], list[float]] | None) -> None:
    """Override reranker (used in tests with deterministic fake reranker)."""
    global _custom_reranker
    _custom_reranker = fn


def _get_reranker() -> TextCrossEncoder:
    global _reranker
    if _reranker is None:
        MODEL_CACHE_DIR.mkdir(parents=True, exist_ok=True)
        _reranker = TextCrossEncoder(model_name=RERANK_MODEL, cache_dir=str(MODEL_CACHE_DIR))
    return _reranker


def rerank_texts(query: str, texts: list[str]) -> list[float]:
    if not texts:
        return []
    if _custom_reranker is not None:
        return list(_custom_reranker(query, texts))
    return [float(s) for s in _get_reranker().rerank(query, texts)]


@dataclass
class RetrievedCandidate:
    chunk_id: str
    document_id: str
    doc_title: str
    doc_date: str
    office_id: str | None
    heading: str
    content: str
    dense_score: float = 0.0
    bm25_score: float = 0.0
    rrf_score: float = 0.0
    rerank_score: float = 0.0


def reciprocal_rank_fusion(
    dense_ids: list[str],
    bm25_ids: list[str],
    k: int = 60,
) -> list[tuple[str, float]]:
    """Fuse two ranked ID lists using Reciprocal Rank Fusion (k=60)."""
    scores: dict[str, float] = {}
    for rank, cid in enumerate(dense_ids, start=1):
        scores[cid] = scores.get(cid, 0.0) + 1.0 / (k + rank)
    for rank, cid in enumerate(bm25_ids, start=1):
        scores[cid] = scores.get(cid, 0.0) + 1.0 / (k + rank)
    return sorted(scores.items(), key=lambda x: x[1], reverse=True)


def retrieve_candidates(
    db: Session,
    query: str,
    store: FaissStore = faiss_store,
    top_k_dense: int = 20,
    top_k_bm25: int = 20,
    top_k_final: int = 5,
    user: User | None = None,
) -> list[RetrievedCandidate]:
    """Hybrid FAISS + BM25 retrieval -> RRF (k=60) -> CrossEncoder rerank."""
    rows = db.execute(
        select(DocumentChunk, Document).join(Document, DocumentChunk.document_id == Document.id)
    ).all()
    if user is not None and user.role not in (UserRole.management, UserRole.admin):
        rows = [
            (c, d)
            for c, d in rows
            if d.status == DocumentStatus.approved and is_user_targeted(user, d.target or "all")
        ]
    if not rows:
        return []

    chunk_map: dict[str, tuple[DocumentChunk, Document]] = {c.id: (c, d) for c, d in rows}
    all_chunks = [c for c, _ in rows]

    # Dense retrieval
    q_vec = embed_texts([query])[0]
    dense_hits = store.search(q_vec, top_k=top_k_dense)
    dense_scores = {cid: score for cid, score in dense_hits if cid in chunk_map}
    dense_ids = [cid for cid, _ in dense_hits if cid in chunk_map]

    # BM25 sparse retrieval
    tokenized_corpus = [(c.heading + " " + c.content).lower().split() for c in all_chunks]
    bm25 = BM25Okapi(tokenized_corpus)
    bm25_raw = bm25.get_scores(query.lower().split())
    bm25_ranked = sorted(
        zip([c.id for c in all_chunks], bm25_raw),
        key=lambda x: x[1],
        reverse=True,
    )[:top_k_bm25]
    bm25_scores = {cid: float(score) for cid, score in bm25_ranked if score > 0}
    bm25_ids = [cid for cid, score in bm25_ranked if score > 0]

    fused = reciprocal_rank_fusion(dense_ids, bm25_ids, k=60)[:20]
    if not fused:
        return []

    candidates: list[RetrievedCandidate] = []
    texts_to_rerank: list[str] = []
    for cid, rrf in fused:
        chunk, doc = chunk_map[cid]
        candidates.append(
            RetrievedCandidate(
                chunk_id=cid,
                document_id=doc.id,
                doc_title=doc.title,
                doc_date=doc.doc_date.isoformat(),
                office_id=doc.office_id,
                heading=chunk.heading,
                content=chunk.content,
                dense_score=dense_scores.get(cid, 0.0),
                bm25_score=bm25_scores.get(cid, 0.0),
                rrf_score=rrf,
            )
        )
        texts_to_rerank.append(f"{chunk.heading}\n{chunk.content}" if chunk.heading else chunk.content)

    rerank_scores = rerank_texts(query, texts_to_rerank)
    for cand, r_score in zip(candidates, rerank_scores):
        cand.rerank_score = r_score

    candidates.sort(key=lambda c: c.rerank_score, reverse=True)
    return candidates[:top_k_final]
