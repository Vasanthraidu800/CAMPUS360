from datetime import date
import io
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from pypdf import PdfReader
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_current_user, require_role
from app.models.campus import Document, DocumentChunk, DocumentStatus, Office
from app.models.user import AuditLog, User, UserRole
from app.schemas.campus import DocumentCreate, DocumentDetailOut, DocumentListOut
from app.services.faiss_store import faiss_store
from app.services.ingestion import ingest_document

router = APIRouter(prefix="/api/documents", tags=["documents"])

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
ALLOWED_EXTENSIONS = {".pdf", ".txt", ".md"}


def _extract_text(filename: str, raw: bytes) -> str:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Unsupported file type. Allowed: .pdf, .txt, .md",
        )
    if ext in {".txt", ".md"}:
        return raw.decode("utf-8", errors="replace").strip()
    reader = PdfReader(io.BytesIO(raw))
    pages = [page.extract_text() or "" for page in reader.pages]
    return "\n".join(pages).strip()


def _with_chunk_counts(db: Session, docs: list[Document]) -> list[DocumentListOut]:
    counts = dict(
        db.execute(
            select(DocumentChunk.document_id, func.count(DocumentChunk.id)).group_by(DocumentChunk.document_id)
        ).all()
    )
    out: list[DocumentListOut] = []
    for d in docs:
        c = int(counts.get(d.id, 0))
        item = DocumentListOut.model_validate(d)
        item.chunk_count = c
        item.indexed = c > 0
        out.append(item)
    return out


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
    return _with_chunk_counts(db, docs)


@router.get("/{doc_id}", response_model=DocumentDetailOut)
def get_document(
    doc_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentDetailOut:
    doc = db.get(Document, doc_id)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
    c = int(db.scalar(select(func.count(DocumentChunk.id)).where(DocumentChunk.document_id == doc.id)) or 0)
    out = DocumentDetailOut.model_validate(doc)
    out.chunk_count = c
    out.indexed = c > 0
    return out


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


@router.post("/upload", response_model=DocumentDetailOut, status_code=status.HTTP_201_CREATED)
async def upload_document(
    file: UploadFile = File(...),
    title: str = Form(...),
    category: str = Form(...),
    doc_date: date = Form(...),
    office_id: str | None = Form(default=None),
    current_user: User = Depends(require_role(UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> DocumentDetailOut:
    if office_id is not None and db.get(Office, office_id) is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid office_id")
    if db.scalar(select(Document).where(Document.title == title)) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Document title already exists")

    raw = await file.read()
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="File exceeds 10 MB limit")

    text = _extract_text(file.filename or "", raw)
    if not text:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Uploaded file contains no text")

    doc = Document(
        title=title,
        category=category,
        source=file.filename or "upload",
        doc_date=doc_date,
        office_id=office_id,
        content_text=text,
        status=DocumentStatus.approved,
        created_by=current_user.id,
    )
    db.add(doc)
    db.flush()
    chunk_count = ingest_document(db, doc)
    db.add(AuditLog(user_id=current_user.id, action="document_uploaded", detail=f"Uploaded {doc.title}"))
    db.commit()
    db.refresh(doc)

    out = DocumentDetailOut.model_validate(doc)
    out.chunk_count = chunk_count
    out.indexed = chunk_count > 0
    return out


@router.delete("/{doc_id}", status_code=status.HTTP_200_OK)
def delete_document(
    doc_id: str,
    current_user: User = Depends(require_role(UserRole.admin)),
    db: Session = Depends(get_db),
) -> dict[str, str | int]:
    doc = db.get(Document, doc_id)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    title = doc.title
    db.execute(delete(DocumentChunk).where(DocumentChunk.document_id == doc_id))
    db.delete(doc)
    db.add(AuditLog(user_id=current_user.id, action="document_deleted", detail=f"Deleted {title}"))
    db.commit()
    remaining = faiss_store.rebuild_from_db(db)
    return {"status": "deleted", "id": doc_id, "index_total": remaining}
