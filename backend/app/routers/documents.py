from datetime import date
import io
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status, Request
from fastapi.responses import FileResponse
from pypdf import PdfReader
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.rate_limit import limiter, write_limit
from app.core.security import get_current_user, require_role
from app.models.academics import Course
from app.models.campus import Document, DocumentChunk, DocumentStatus, Office
from app.models.user import AuditLog, User, UserRole
from app.schemas.campus import DocumentCreate, DocumentDetailOut, DocumentListOut
from app.services.academics import is_user_targeted
from app.services.faiss_store import faiss_store
from app.services.ingestion import ingest_document
from app.services.storage import (
    ALLOWED_EXTENSIONS,
    delete_stored_file,
    resolve_stored_file,
    save_document_bytes,
)

router = APIRouter(prefix="/api/documents", tags=["documents"])

MAX_UPLOAD_BYTES = 10 * 1024 * 1024


def _can_view_document(user: User, doc: Document) -> bool:
    if user.role in (UserRole.management, UserRole.admin):
        return True
    if doc.status != DocumentStatus.approved:
        return False
    return is_user_targeted(user, doc.target or "all")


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


def _populate_doc_fields(
    out: DocumentListOut | DocumentDetailOut,
    doc: Document,
    courses: dict[str, Course],
    chunk_count: int,
) -> None:
    course = courses.get(doc.course_id) if doc.course_id else None
    out.course_code = course.code if course else None
    out.course_name = course.name if course else None
    has_file = resolve_stored_file(doc.file_path) is not None
    out.has_file = has_file
    out.download_url = f"/api/documents/{doc.id}/download" if has_file else None
    out.chunk_count = chunk_count
    out.indexed = chunk_count > 0


def _with_chunk_counts(db: Session, docs: list[Document]) -> list[DocumentListOut]:
    counts = dict(
        db.execute(
            select(DocumentChunk.document_id, func.count(DocumentChunk.id)).group_by(DocumentChunk.document_id)
        ).all()
    )
    courses = {c.id: c for c in db.scalars(select(Course)).all()}
    out: list[DocumentListOut] = []
    for d in docs:
        c = int(counts.get(d.id, 0))
        item = DocumentListOut.model_validate(d)
        _populate_doc_fields(item, d, courses, c)
        out.append(item)
    return out


@router.get("", response_model=list[DocumentListOut])
def list_documents(
    category: str | None = Query(default=None),
    course_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
    materials_only: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DocumentListOut]:
    stmt = select(Document)
    if category and category.strip():
        stmt = stmt.where(Document.category.ilike(category.strip()))
    if course_id == "__general__":
        stmt = stmt.where(Document.course_id.is_(None))
    elif course_id and course_id.strip():
        stmt = stmt.where(Document.course_id == course_id.strip())
    if materials_only:
        stmt = stmt.where(Document.course_id.is_not(None))

    docs = db.scalars(stmt.order_by(Document.doc_date.desc())).all()
    visible = [d for d in docs if _can_view_document(current_user, d)]
    if q and q.strip():
        needle = q.strip().lower()
        visible = [
            d
            for d in visible
            if needle in d.title.lower()
            or needle in (d.description or "").lower()
            or needle in d.category.lower()
            or needle in d.source.lower()
            or needle in (d.original_filename or "").lower()
        ]
    return _with_chunk_counts(db, visible)


@router.get("/{doc_id}", response_model=DocumentDetailOut)
def get_document(
    doc_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentDetailOut:
    doc = db.get(Document, doc_id)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
    if not _can_view_document(current_user, doc):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to access this document")
    c = int(db.scalar(select(func.count(DocumentChunk.id)).where(DocumentChunk.document_id == doc.id)) or 0)
    courses = {crs.id: crs for crs in db.scalars(select(Course)).all()}
    out = DocumentDetailOut.model_validate(doc)
    _populate_doc_fields(out, doc, courses, c)
    return out


@router.get("/{doc_id}/download")
def download_document(
    doc_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FileResponse:
    doc = db.get(Document, doc_id)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
    if not _can_view_document(current_user, doc):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to download this document")
    resolved = resolve_stored_file(doc.file_path)
    if resolved is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document file is not available for download")

    download_name = doc.original_filename or resolved.name
    media_type = doc.content_type or "application/octet-stream"
    return FileResponse(
        path=resolved,
        media_type=media_type,
        filename=download_name,
        headers={"X-Content-Type-Options": "nosniff"},
    )


@router.post("", response_model=DocumentDetailOut, status_code=status.HTTP_201_CREATED)
@limiter.limit(write_limit)
def create_document(request: Request, 
    payload: DocumentCreate,
    current_user: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> DocumentDetailOut:
    if current_user.role == UserRole.faculty and not payload.course_id:
        raise HTTPException(status_code=403, detail="Faculty may only publish course materials (course_id required)")
    if payload.office_id is not None and db.get(Office, payload.office_id) is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid office_id")
    if payload.course_id is not None and db.get(Course, payload.course_id) is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid course_id")
    if db.scalar(select(Document).where(Document.title == payload.title)) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Document title already exists")

    doc = Document(**payload.model_dump(), created_by=current_user.id)
    db.add(doc)
    db.flush()
    chunk_count = ingest_document(db, doc) if doc.status == DocumentStatus.approved else 0
    db.add(AuditLog(user_id=current_user.id, action="document_created", detail=f"Document {doc.title}"))
    db.commit()
    db.refresh(doc)
    courses = {crs.id: crs for crs in db.scalars(select(Course)).all()}
    out = DocumentDetailOut.model_validate(doc)
    _populate_doc_fields(out, doc, courses, chunk_count)
    return out


@router.post("/upload", response_model=DocumentDetailOut, status_code=status.HTTP_201_CREATED)
@limiter.limit(write_limit)
async def upload_document(
    request: Request,
    file: UploadFile = File(...),
    title: str = Form(...),
    category: str = Form(...),
    doc_date: date = Form(...),
    office_id: str | None = Form(default=None),
    course_id: str | None = Form(default=None),
    description: str | None = Form(default=None),
    target: str = Form(default="all"),
    current_user: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> DocumentDetailOut:
    if current_user.role == UserRole.faculty and not (course_id and course_id.strip()):
        raise HTTPException(status_code=403, detail="Faculty may only upload course materials (course_id required)")
    if office_id is not None and office_id != "" and db.get(Office, office_id) is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid office_id")
    norm_office = office_id if office_id else None
    norm_course = course_id.strip() if course_id and course_id.strip() else None
    if norm_course is not None and db.get(Course, norm_course) is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid course_id")
    if db.scalar(select(Document).where(Document.title == title)) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Document title already exists")

    raw = await file.read()
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="File exceeds 10 MB limit")

    text = _extract_text(file.filename or "", raw)
    if not text:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Uploaded file contains no text")

    stored_name, orig_name, content_type = save_document_bytes(file.filename or "upload.txt", raw)

    doc = Document(
        title=title,
        category=category,
        source=orig_name,
        doc_date=doc_date,
        office_id=norm_office,
        course_id=norm_course,
        description=(description.strip() if description and description.strip() else text[:180]),
        target=(target.strip() if target and target.strip() else "all"),
        original_filename=orig_name,
        content_type=content_type,
        file_path=stored_name,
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

    courses = {crs.id: crs for crs in db.scalars(select(Course)).all()}
    out = DocumentDetailOut.model_validate(doc)
    _populate_doc_fields(out, doc, courses, chunk_count)
    return out


@router.delete("/{doc_id}", status_code=status.HTTP_200_OK)
def delete_document(
    doc_id: str,
    current_user: User = Depends(require_role(UserRole.faculty, UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> dict[str, str | int]:
    doc = db.get(Document, doc_id)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    if current_user.role == UserRole.faculty and doc.created_by != current_user.id:
        raise HTTPException(status_code=403, detail="Faculty may only delete their own materials")
    title = doc.title
    stored_path = doc.file_path
    db.execute(delete(DocumentChunk).where(DocumentChunk.document_id == doc_id))
    db.delete(doc)
    db.add(AuditLog(user_id=current_user.id, action="document_deleted", detail=f"Deleted {title}"))
    db.commit()
    delete_stored_file(stored_path)
    remaining = faiss_store.rebuild_from_db(db)
    return {"status": "deleted", "id": doc_id, "index_total": remaining}


@router.post("/{doc_id}/approve", response_model=DocumentDetailOut)
def approve_document(doc_id: str, current_user: User = Depends(require_role(UserRole.management, UserRole.admin)), db: Session = Depends(get_db)) -> DocumentDetailOut:
    doc = db.get(Document, doc_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found")
    doc.status = DocumentStatus.approved
    db.flush()
    chunk_count = ingest_document(db, doc)
    db.add(AuditLog(user_id=current_user.id, action="document_approved", detail=f"Document {doc.title}"))
    db.commit(); db.refresh(doc)
    courses = {crs.id: crs for crs in db.scalars(select(Course)).all()}
    out = DocumentDetailOut.model_validate(doc)
    _populate_doc_fields(out, doc, courses, chunk_count)
    return out
