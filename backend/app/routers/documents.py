from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_current_user, require_role
from app.models.campus import Document, Office
from app.models.user import AuditLog, User, UserRole
from app.schemas.campus import DocumentCreate, DocumentDetailOut, DocumentListOut

router = APIRouter(prefix="/api/documents", tags=["documents"])


@router.get("", response_model=list[DocumentListOut])
def list_documents(
    category: str | None = Query(default=None),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DocumentListOut]:
    stmt = select(Document)
    if category:
        stmt = stmt.where(Document.category.ilike(category.strip()))
    docs = db.scalars(stmt.order_by(Document.doc_date.desc())).all()
    return [DocumentListOut.model_validate(d) for d in docs]


@router.get("/{doc_id}", response_model=DocumentDetailOut)
def get_document(
    doc_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentDetailOut:
    doc = db.get(Document, doc_id)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
    return DocumentDetailOut.model_validate(doc)


@router.post("", response_model=DocumentDetailOut, status_code=status.HTTP_201_CREATED)
def create_document(
    payload: DocumentCreate,
    current_user: User = Depends(require_role(UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> DocumentDetailOut:
    if payload.office_id is not None and db.get(Office, payload.office_id) is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid office_id")
    if db.scalar(select(Document).where(Document.title == payload.title)) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Document title already exists")

    doc = Document(**payload.model_dump(), created_by=current_user.id)
    db.add(doc)
    db.flush()
    db.add(AuditLog(user_id=current_user.id, action="document_created", detail=f"Document {doc.title}"))
    db.commit()
    db.refresh(doc)
    return DocumentDetailOut.model_validate(doc)
