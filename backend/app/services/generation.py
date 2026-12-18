import math
import time
from typing import Callable

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.campus import Office, Service
from app.models.user import User
from app.schemas.assistant import AskResponse, CitationOut, OfficeSummaryOut
from app.services.retrieval import RetrievedCandidate, retrieve_candidates

_custom_llm: Callable[[str], str] | None = None


def set_llm_provider(fn: Callable[[str], str] | None) -> None:
    """Override LLM call (used in tests)."""
    global _custom_llm
    _custom_llm = fn


def _sigmoid(x: float) -> float:
    if x >= 0:
        return 1.0 / (1.0 + math.exp(-x))
    z = math.exp(x)
    return z / (1.0 + z)


def _match_service(db: Session, question: str) -> Service | None:
    q_lower = question.lower()
    services = db.scalars(select(Service)).all()
    best: tuple[int, Service] | None = None
    for svc in services:
        words = [w for w in svc.name.lower().replace("(", " ").replace(")", " ").split() if len(w) > 3]
        hits = sum(1 for w in words if w in q_lower)
        if svc.category.lower() in q_lower:
            hits += 1
        if hits > 0 and (best is None or hits > best[0]):
            best = (hits, svc)
    return best[1] if best else None


def _office_to_summary(office: Office | None) -> OfficeSummaryOut | None:
    if office is None:
        return None
    return OfficeSummaryOut(
        name=office.name,
        building=office.building,
        floor=office.floor,
        contact=f"{office.contact_phone} | {office.contact_email}",
    )


def _build_prompt(question: str, candidates: list[RetrievedCandidate], matched_svc: Service | None) -> str:
    ctx_parts = []
    for c in candidates:
        ctx_parts.append(f"[{c.doc_title}, {c.doc_date}]\n{c.content}")
    if matched_svc is not None:
        ctx_parts.append(
            f"[Service: {matched_svc.name}]\n"
            f"Fee: {matched_svc.fee}; Processing: {matched_svc.processing_time}; "
            f"Required documents: {', '.join(matched_svc.required_documents)}; "
            f"Steps: {'; '.join(matched_svc.procedure_steps)}"
        )
    context = "\n\n".join(ctx_parts)
    return (
        "You are Campus360 Assistant. Answer ONLY from the provided context. "
        "Include inline citations as [Document Title, YYYY-MM-DD]. "
        "If the context lacks the answer, state clearly that you do not have that information.\n\n"
        f"Context:\n{context}\n\nQuestion: {question}\nAnswer:"
    )


def _call_gemini(prompt: str, api_key: str) -> str:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={api_key}"
    resp = httpx.post(
        url,
        json={"contents": [{"parts": [{"text": prompt}]}]},
        timeout=15.0,
    )
    resp.raise_for_status()
    data = resp.json()
    return data["candidates"][0]["content"]["parts"][0]["text"].strip()


def _call_groq(prompt: str, api_key: str) -> str:
    resp = httpx.post(
        "https://api.groq.com/openai/v1/chat/completions",
        headers={"Authorization": f"Bearer {api_key}"},
        json={
            "model": "llama-3.1-8b-instant",
            "messages": [{"role": "user", "content": prompt}],
            "temperature": 0.1,
        },
        timeout=15.0,
    )
    resp.raise_for_status()
    return resp.json()["choices"][0]["message"]["content"].strip()


def _extractive_fallback(candidates: list[RetrievedCandidate], matched_svc: Service | None) -> str:
    top = candidates[0]
    parts = [f"{top.content} [{top.doc_title}, {top.doc_date}]"]
    if matched_svc is not None:
        parts.append(
            f"Service details ({matched_svc.name}): Fee {matched_svc.fee}, "
            f"Processing {matched_svc.processing_time}, "
            f"Required: {', '.join(matched_svc.required_documents)}."
        )
    return " ".join(parts)


def answer_question(db: Session, question: str, user: User | None = None) -> AskResponse:
    t0 = time.perf_counter()
    candidates = retrieve_candidates(db, question, user=user)
    matched_svc = _match_service(db, question)

    # Resolve office / navigate_to
    office_id: str | None = None
    if matched_svc is not None:
        office_id = matched_svc.office_id
    elif candidates and candidates[0].office_id:
        office_id = candidates[0].office_id
    else:
        office_id = "admin-office-101"

    office = db.get(Office, office_id) if office_id else None
    office_summary = _office_to_summary(office)

    top_score = candidates[0].rerank_score if candidates else -10.0
    abstained = (not candidates) or (top_score < settings.rag_abstain_threshold)

    if abstained:
        contact_hint = f" Please contact {office.name} ({office.building}, {office.floor})." if office else ""
        answer = f"I do not have verified campus policy information to answer that question.{contact_hint}"
        citations: list[CitationOut] = []
        confidence = round(min(0.45, _sigmoid(top_score)), 3)
    else:
        prompt = _build_prompt(question, candidates, matched_svc)
        if _custom_llm is not None:
            answer = _custom_llm(prompt)
        elif settings.gemini_api_key:
            try:
                answer = _call_gemini(prompt, settings.gemini_api_key)
            except Exception:
                answer = _extractive_fallback(candidates, matched_svc)
        elif settings.groq_api_key:
            try:
                answer = _call_groq(prompt, settings.groq_api_key)
            except Exception:
                answer = _extractive_fallback(candidates, matched_svc)
        else:
            answer = _extractive_fallback(candidates, matched_svc)

        seen_docs: set[str] = set()
        citations = []
        for c in candidates[:3]:
            if c.document_id not in seen_docs:
                seen_docs.add(c.document_id)
                citations.append(CitationOut(title=c.doc_title, date=c.doc_date, document_id=c.document_id))
        confidence = round(_sigmoid(top_score), 3)

    latency_ms = int((time.perf_counter() - t0) * 1000)
    return AskResponse(
        answer=answer,
        citations=citations,
        confidence=confidence,
        office=office_summary,
        navigate_to=office_id,
        abstained=abstained,
        latency_ms=latency_ms,
    )
