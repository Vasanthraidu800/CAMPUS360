import hashlib

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.core.rate_limit import limiter
from app.core.security import get_current_user
from app.models.user import AuditLog, User
from app.schemas.assistant import AskRequest, AskResponse
from app.services.generation import answer_question

router = APIRouter(prefix="/api/assistant", tags=["assistant"])


def _ask_limit() -> str:
    return settings.ask_rate_limit


@router.post("/ask", response_model=AskResponse)
@limiter.limit(_ask_limit)
def ask_assistant(
    request: Request,
    payload: AskRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AskResponse:
    result = answer_question(db, payload.question, user=current_user)
    q_hash = hashlib.sha256(payload.question.encode("utf-8")).hexdigest()[:16]
    db.add(
        AuditLog(
            user_id=current_user.id,
            action="assistant_ask",
            detail=f"q_hash={q_hash} abstained={result.abstained}",
        )
    )
    db.commit()
    return result


import re
import time
from fastapi import HTTPException
from app.models.campus import Document, DocumentStatus
from app.schemas.assistant import CitationOut, NotesAskRequest, NotesSummaryRequest, NotesSummaryResponse
from app.services.academics import is_user_targeted
from app.models.user import UserRole


def _visible_doc(db, user, doc_id):
    doc = db.get(Document, doc_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found")
    if user.role not in (UserRole.management, UserRole.admin) and (
        doc.status != DocumentStatus.approved or not is_user_targeted(user, doc.target or "all")
    ):
        raise HTTPException(status_code=403, detail="Not authorized to access this document")
    return doc


def _sentences(text):
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text.replace("\n", " ")) if len(s.strip()) > 30]


@router.post("/notes-summary", response_model=NotesSummaryResponse)
def notes_summary(payload: NotesSummaryRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = _visible_doc(db, current_user, payload.document_id)
    sents = _sentences(doc.content_text)
    # Extractive: rank by keyword frequency, keep original order, top 5.
    words = re.findall(r"[a-z]{4,}", doc.content_text.lower())
    freq = {}
    for w in words:
        freq[w] = freq.get(w, 0) + 1
    scored = sorted(enumerate(sents), key=lambda p: -sum(freq.get(w, 0) for w in re.findall(r"[a-z]{4,}", p[1].lower())))
    picked = [s for _, s in sorted(scored[:5])]
    summary = " ".join(picked) if picked else doc.content_text[:500]
    return NotesSummaryResponse(document_id=doc.id, title=doc.title, summary=summary,
                                citations=[CitationOut(title=doc.title, date=doc.doc_date.isoformat(), document_id=doc.id)])


@router.post("/notes-ask", response_model=AskResponse)
def notes_ask(payload: NotesAskRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    started = time.time()
    doc = _visible_doc(db, current_user, payload.document_id)
    qwords = {w for w in re.findall(r"[a-z]{3,}", payload.question.lower())}
    sents = _sentences(doc.content_text)
    scored = sorted(sents, key=lambda s: -len(qwords & set(re.findall(r"[a-z]{3,}", s.lower()))))
    best = [s for s in scored if len(qwords & set(re.findall(r"[a-z]{3,}", s.lower()))) >= 2][:3]
    latency = int((time.time() - started) * 1000)
    if not best:
        return AskResponse(answer="I don't know — this document does not contain enough information to answer that. Please ask your faculty or the relevant office.",
                           citations=[], confidence=0.0, office=None, navigate_to=None, abstained=True, latency_ms=latency)
    return AskResponse(answer=" ".join(best),
                       citations=[CitationOut(title=doc.title, date=doc.doc_date.isoformat(), document_id=doc.id)],
                       confidence=0.8, office=None, navigate_to=None, abstained=False, latency_ms=latency)
