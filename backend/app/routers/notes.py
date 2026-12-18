from datetime import datetime, timezone
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import require_role
from app.models.academics import Course, StudentNote
from app.models.user import User, UserRole
from app.schemas.academics import (
    StudentNoteCreateRequest,
    StudentNoteOut,
    StudentNoteUpdateRequest,
)

router = APIRouter(prefix="/api/notes", tags=["notes"])


def _validate_resource_url(url: str | None) -> str | None:
    if url is None:
        return None
    cleaned = url.strip()
    if not cleaned:
        return None
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Resource link must be a valid http:// or https:// URL",
        )
    return cleaned


def _to_note_out(note: StudentNote, courses: dict[str, Course]) -> StudentNoteOut:
    course = courses.get(note.course_id) if note.course_id else None
    return StudentNoteOut(
        id=note.id,
        student_id=note.student_id,
        course_id=note.course_id,
        course_code=course.code if course else None,
        course_name=course.name if course else None,
        title=note.title,
        content=note.content,
        resource_url=note.resource_url,
        created_at=note.created_at,
        updated_at=note.updated_at,
    )


@router.get("", response_model=list[StudentNoteOut])
def list_notes(
    course_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
    current_user: User = Depends(require_role(UserRole.student)),
    db: Session = Depends(get_db),
) -> list[StudentNoteOut]:
    stmt = select(StudentNote).where(StudentNote.student_id == current_user.id)
    if course_id == "__general__":
        stmt = stmt.where(StudentNote.course_id.is_(None))
    elif course_id:
        stmt = stmt.where(StudentNote.course_id == course_id)

    notes = db.scalars(stmt.order_by(StudentNote.updated_at.desc())).all()
    if q and q.strip():
        needle = q.strip().lower()
        notes = [
            n
            for n in notes
            if needle in n.title.lower() or needle in n.content.lower()
        ]
    courses = {c.id: c for c in db.scalars(select(Course)).all()}
    return [_to_note_out(n, courses) for n in notes]


@router.get("/{note_id}", response_model=StudentNoteOut)
def get_note(
    note_id: str,
    current_user: User = Depends(require_role(UserRole.student)),
    db: Session = Depends(get_db),
) -> StudentNoteOut:
    note = db.get(StudentNote, note_id)
    if note is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found")
    if note.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to access this note")
    courses = {c.id: c for c in db.scalars(select(Course)).all()}
    return _to_note_out(note, courses)


@router.post("", response_model=StudentNoteOut, status_code=status.HTTP_201_CREATED)
def create_note(
    payload: StudentNoteCreateRequest,
    current_user: User = Depends(require_role(UserRole.student)),
    db: Session = Depends(get_db),
) -> StudentNoteOut:
    title = payload.title.strip()
    content = payload.content.strip()
    if not title or not content:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Note title and content cannot be empty",
        )
    course_id = payload.course_id.strip() if payload.course_id else None
    if course_id == "":
        course_id = None
    if course_id is not None and db.get(Course, course_id) is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid course_id")

    now = datetime.now(timezone.utc)
    note = StudentNote(
        student_id=current_user.id,
        course_id=course_id,
        title=title,
        content=content,
        resource_url=_validate_resource_url(payload.resource_url),
        created_at=now,
        updated_at=now,
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    courses = {c.id: c for c in db.scalars(select(Course)).all()}
    return _to_note_out(note, courses)


@router.put("/{note_id}", response_model=StudentNoteOut)
def update_note(
    note_id: str,
    payload: StudentNoteUpdateRequest,
    current_user: User = Depends(require_role(UserRole.student)),
    db: Session = Depends(get_db),
) -> StudentNoteOut:
    note = db.get(StudentNote, note_id)
    if note is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found")
    if note.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to modify this note")

    updates = payload.model_dump(exclude_unset=True)
    if "title" in updates:
        title = (updates["title"] or "").strip()
        if not title:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Title cannot be empty")
        note.title = title
    if "content" in updates:
        content = (updates["content"] or "").strip()
        if not content:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Content cannot be empty")
        note.content = content
    if "course_id" in updates:
        cid = updates["course_id"].strip() if updates["course_id"] else None
        if cid == "":
            cid = None
        if cid is not None and db.get(Course, cid) is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid course_id")
        note.course_id = cid
    if "resource_url" in updates:
        note.resource_url = _validate_resource_url(updates["resource_url"])

    note.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(note)
    courses = {c.id: c for c in db.scalars(select(Course)).all()}
    return _to_note_out(note, courses)


@router.delete("/{note_id}", status_code=status.HTTP_200_OK)
def delete_note(
    note_id: str,
    current_user: User = Depends(require_role(UserRole.student)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    note = db.get(StudentNote, note_id)
    if note is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found")
    if note.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to delete this note")
    db.delete(note)
    db.commit()
    return {"status": "deleted", "id": note_id}
