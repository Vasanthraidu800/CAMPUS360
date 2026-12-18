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
