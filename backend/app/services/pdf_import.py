from __future__ import annotations

from collections import OrderedDict
from datetime import date, datetime, timedelta, timezone
import io
import json
from pathlib import Path
import re
from typing import Callable
import uuid

from pypdf import PdfReader
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.academics import (
    Assignment,
    AttendanceRecord,
    CampusEvent,
    Course,
    Notice,
    NoticePriority,
    TimetableEntry,
    TimetableStatus,
)
from app.models.campus import Document, DocumentChunk, DocumentStatus, Office, Service
from app.models.user import AuditLog, User, UserRole
from app.schemas.pdf_import import (
    ImportSectionCounts,
    PdfImportConfirmRequest,
    PdfImportConfirmResponse,
    StructuredImportData,
)
from app.services.academics import get_targeted_users, notify_users
from app.services.faiss_store import faiss_store
from app.services.generation import _call_gemini, _call_groq
from app.services.ingestion import ingest_document
from app.services.navigation import get_campus_graph
from app.services.storage import save_document_bytes

MAX_PDF_BYTES = 10 * 1024 * 1024

PERIOD_SLOTS: dict[str, tuple[str, str]] = {
    "1": ("09:00", "09:50"),
    "2": ("10:00", "10:50"),
    "3": ("11:00", "11:50"),
    "4": ("13:00", "13:50"),
    "5": ("14:00", "14:50"),
    "6": ("15:00", "15:50"),
}

DAY_ALIASES: dict[str, str] = {
    "mon": "Mon",
    "monday": "Mon",
    "tue": "Tue",
    "tuesday": "Tue",
    "wed": "Wed",
    "wednesday": "Wed",
    "thu": "Thu",
    "thursday": "Thu",
    "fri": "Fri",
    "friday": "Fri",
    "sat": "Sat",
    "saturday": "Sat",
}

_custom_import_llm: Callable[[str], str] | None = None
_pdf_preview_cache: OrderedDict[str, tuple[str, bytes]] = OrderedDict()
_MAX_CACHED_PREVIEWS = 25


class MissingLLMKeyError(RuntimeError):
    """Raised when neither GEMINI_API_KEY nor GROQ_API_KEY is configured."""


class PDFExtractionError(ValueError):
    """Raised when PDF bytes are invalid or contain no extractable text."""


class LLMStructureError(RuntimeError):
    """Raised when the LLM output cannot be parsed into the strict JSON schema."""


def set_import_llm_provider(fn: Callable[[str], str] | None) -> None:
    """Override LLM call for structured PDF import (used in tests)."""
    global _custom_import_llm
    _custom_import_llm = fn


def cache_preview_pdf(filename: str, raw: bytes) -> str:
    import_id = str(uuid.uuid4())
    _pdf_preview_cache[import_id] = (filename, raw)
    while len(_pdf_preview_cache) > _MAX_CACHED_PREVIEWS:
        _pdf_preview_cache.popitem(last=False)
    return import_id


def pop_cached_pdf(import_id: str | None) -> tuple[str, bytes] | None:
    if not import_id:
        return None
    return _pdf_preview_cache.pop(import_id, None)


def extract_pdf_text(raw: bytes) -> str:
    if not raw:
        raise PDFExtractionError("Uploaded PDF file is empty")
    try:
        reader = PdfReader(io.BytesIO(raw))
        pages = [page.extract_text() or "" for page in reader.pages]
    except Exception as exc:
        raise PDFExtractionError(f"Could not read PDF: {exc}") from exc
    text = "\n".join(pages).strip()
    if not text:
        raise PDFExtractionError("Uploaded PDF contains no extractable text")
    return text


def _build_extraction_prompt(text: str) -> str:
    return (
        "You are a strict JSON extractor for Campus360 university circulars. "
        "Extract structured campus data from the PDF text below and return ONLY valid JSON "
        "(no markdown, no explanation, no code fences) matching this exact schema:\n"
        "{\n"
        '  "notices": [{"title": string, "body": string, "target_role": string|null, "target_section": string|null, "priority": "normal"|"emergency"}],\n'
        '  "timetable_entries": [{"section": string, "day_of_week": "Mon"|"Tue"|"Wed"|"Thu"|"Fri"|"Sat", "period": string, "subject_code": string, "faculty_name": string, "room": string}],\n'
        '  "attendance_records": [{"student_roll": string, "subject_code": string, "classes_held": integer, "classes_attended": integer}],\n'
        '  "events": [{"title": string, "description": string, "date": "YYYY-MM-DD", "venue": string}],\n'
        '  "assignments": [{"title": string, "subject_code": string, "due_date": "YYYY-MM-DD", "description": string}],\n'
        '  "services": [{"name": string, "office_name": string, "description": string, "required_documents": [string]}]\n'
        "}\n"
        "Rules: Use an empty list [] for any section not present in the PDF. "
        "Do not invent records that are not in the text.\n\n"
        f"PDF Text:\n{text[:18000]}\n"
    )


def _strip_json_fences(raw_text: str) -> str:
    cleaned = raw_text.strip()
    fence_match = re.match(r"^```(?:json)?\s*(.*?)\s*```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    return cleaned


def structure_pdf_text(text: str) -> StructuredImportData:
    prompt = _build_extraction_prompt(text)

    if _custom_import_llm is not None:
        raw_json = _custom_import_llm(prompt)
    elif settings.gemini_api_key or settings.groq_api_key:
        raw_json = None
        last_err: Exception | None = None
        if settings.gemini_api_key:
            try:
                raw_json = _call_gemini(prompt, settings.gemini_api_key)
            except Exception as exc:
                last_err = exc
        if raw_json is None and settings.groq_api_key:
            try:
                raw_json = _call_groq(prompt, settings.groq_api_key)
            except Exception as exc:
                last_err = exc
        if raw_json is None:
            raise LLMStructureError(f"LLM extraction failed: {last_err}")
    else:
        raise MissingLLMKeyError("structured import needs GEMINI_API_KEY or GROQ_API_KEY")

    try:
        parsed = json.loads(_strip_json_fences(raw_json))
        return StructuredImportData.model_validate(parsed)
    except Exception as exc:
        raise LLMStructureError(f"Invalid structured JSON from LLM: {exc}") from exc


def _parse_date_flexible(value: str) -> date | None:
    s = (value or "").strip()
    if not s:
        return None
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d", "%b %d, %Y", "%d %b %Y"):
        try:
            return datetime.strptime(s[:10] if len(s) >= 10 and fmt == "%Y-%m-%d" else s, fmt).date()
        except ValueError:
            continue
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).date()
    except ValueError:
        return None


def _parse_period(period: str | int) -> tuple[str, str] | None:
    raw = str(period).strip()
    if not raw:
        return None
    digits = re.sub(r"^(?:period|p)\s*", "", raw, flags=re.IGNORECASE).strip()
    if digits in PERIOD_SLOTS:
        return PERIOD_SLOTS[digits]
    m = re.match(r"^(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$", raw)
    if m:
        s_t = m.group(1).zfill(5)
        e_t = m.group(2).zfill(5)
        return (s_t, e_t)
    return None


def _normalize_day(day: str) -> str | None:
    return DAY_ALIASES.get((day or "").strip().lower())


def _resolve_room_node(room: str) -> str:
    raw = (room or "").strip()
    if not raw:
        return "academic-room-101"
    graph = get_campus_graph()
    if raw in graph.nodes:
        return raw
    needle = raw.lower()
    for nid, node in graph.nodes.items():
        if needle == node["name"].lower() or needle in node["name"].lower() or needle in nid.lower():
            return nid
    return raw


def _build_lookups(db: Session) -> dict:
    courses_by_code: dict[str, Course] = {}
    for c in db.scalars(select(Course)).all():
        courses_by_code[c.code.strip().upper()] = c
        courses_by_code[c.id.strip().upper()] = c

    students_by_roll: dict[str, User] = {}
    for u in db.scalars(select(User).where(User.role == UserRole.student)).all():
        if u.roll_number:
            students_by_roll[u.roll_number.strip().upper()] = u

    faculty_list = db.scalars(select(User).where(User.role == UserRole.faculty)).all()
    faculty_by_name = {f.name.strip().lower(): f for f in faculty_list}

    offices = db.scalars(select(Office)).all()
    offices_by_key: dict[str, Office] = {}
    for o in offices:
        offices_by_key[o.id.strip().lower()] = o
        offices_by_key[o.name.strip().lower()] = o

    return {
        "courses": courses_by_code,
        "students": students_by_roll,
        "faculty_list": faculty_list,
        "faculty_by_name": faculty_by_name,
        "offices": offices,
        "offices_by_key": offices_by_key,
    }


def _match_office(lookups: dict, office_name: str) -> Office | None:
    key = (office_name or "").strip().lower()
    if not key:
        return None
    if key in lookups["offices_by_key"]:
        return lookups["offices_by_key"][key]
    for o in lookups["offices"]:
        if key in o.name.lower() or o.name.lower() in key:
            return o
    return None


def _match_faculty(lookups: dict, faculty_name: str) -> tuple[User | None, bool]:
    key = (faculty_name or "").strip().lower()
    if key and key in lookups["faculty_by_name"]:
        return lookups["faculty_by_name"][key], True
    if key:
        for fname, user in lookups["faculty_by_name"].items():
            if key in fname or fname in key:
                return user, True
    if lookups["faculty_list"]:
        return lookups["faculty_list"][0], False
    return None, False


def validate_import_data(db: Session, data: StructuredImportData) -> list[str]:
    lookups = _build_lookups(db)
    warnings: list[str] = []

    for idx, item in enumerate(data.timetable_entries, start=1):
        if item.subject_code.strip().upper() not in lookups["courses"]:
            warnings.append(f"Timetable #{idx}: unknown subject_code '{item.subject_code}' (will be skipped)")
        if _normalize_day(item.day_of_week) is None:
            warnings.append(f"Timetable #{idx}: invalid day_of_week '{item.day_of_week}' (will be skipped)")
        if _parse_period(item.period) is None:
            warnings.append(f"Timetable #{idx}: invalid period '{item.period}' (will be skipped)")
        _, exact_fac = _match_faculty(lookups, item.faculty_name)
        if item.faculty_name.strip() and not exact_fac:
            warnings.append(f"Timetable #{idx}: unknown faculty '{item.faculty_name}' (default faculty will be assigned)")

    for idx, item in enumerate(data.attendance_records, start=1):
        if item.student_roll.strip().upper() not in lookups["students"]:
            warnings.append(f"Attendance #{idx}: unknown student_roll '{item.student_roll}' (will be skipped)")
        if item.subject_code.strip().upper() not in lookups["courses"]:
            warnings.append(f"Attendance #{idx}: unknown subject_code '{item.subject_code}' (will be skipped)")
        if item.classes_attended > item.classes_held:
            warnings.append(f"Attendance #{idx}: classes_attended ({item.classes_attended}) > classes_held ({item.classes_held}) (will be skipped)")

    for idx, item in enumerate(data.events, start=1):
        if _parse_date_flexible(item.date) is None:
            warnings.append(f"Event #{idx} ('{item.title}'): unparseable date '{item.date}' (will be skipped)")

    for idx, item in enumerate(data.assignments, start=1):
        if item.subject_code.strip().upper() not in lookups["courses"]:
            warnings.append(f"Assignment #{idx} ('{item.title}'): unknown subject_code '{item.subject_code}' (will be skipped)")
        if _parse_date_flexible(item.due_date) is None:
            warnings.append(f"Assignment #{idx} ('{item.title}'): unparseable due_date '{item.due_date}' (will be skipped)")

    for idx, item in enumerate(data.services, start=1):
        if _match_office(lookups, item.office_name) is None:
            warnings.append(f"Service #{idx} ('{item.name}'): unknown office '{item.office_name}' (will be skipped)")

    return warnings


def _slugify_id(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug[:72] or f"svc-{uuid.uuid4().hex[:8]}"


def confirm_import(
    db: Session,
    payload: PdfImportConfirmRequest,
    current_user: User,
) -> PdfImportConfirmResponse:
    lookups = _build_lookups(db)
    warnings: list[str] = []
    written = ImportSectionCounts()
    data = payload.data

    # 1. Notices
    for item in data.notices:
        title = item.title.strip()
        body = item.body.strip()
        if not title or not body:
            continue
        target = "all"
        if item.target_section and item.target_section.strip():
            sec = item.target_section.strip()
            target = sec if sec.startswith("section:") else f"section:{sec}"
        elif item.target_role and item.target_role.strip() and item.target_role.strip().lower() != "all":
            target = item.target_role.strip()

        prio = (
            NoticePriority.emergency
            if (item.priority or "").strip().lower() == "emergency"
            else NoticePriority.normal
        )

        existing_notice = db.scalar(
            select(Notice).where(Notice.title == title, Notice.target == target)
        )
        if existing_notice is None:
            notice = Notice(
                title=title,
                body=body,
                category=payload.category or "Circular",
                priority=prio,
                author_id=current_user.id,
                author_role=current_user.role.value,
                target=target,
            )
            db.add(notice)
            db.flush()
            if prio == NoticePriority.emergency:
                targeted = get_targeted_users(db, target)
                notify_users(
                    db,
                    [u.id for u in targeted],
                    notif_type="emergency_notice",
                    title=f"EMERGENCY: {title}",
                    body=body,
                    related_id=notice.id,
                )
        else:
            existing_notice.body = body
            existing_notice.priority = prio
        written.notices += 1

    # 2. Timetable entries (upsert by section + day_of_week + start_time)
    for idx, item in enumerate(data.timetable_entries, start=1):
        course = lookups["courses"].get(item.subject_code.strip().upper())
        day = _normalize_day(item.day_of_week)
        slot = _parse_period(item.period)
        if course is None:
            warnings.append(f"Skipped timetable #{idx}: unknown subject_code '{item.subject_code}'")
            continue
        if day is None or slot is None:
            warnings.append(f"Skipped timetable #{idx}: invalid day/period ({item.day_of_week}/{item.period})")
            continue
        faculty, _ = _match_faculty(lookups, item.faculty_name)
        if faculty is None:
            warnings.append(f"Skipped timetable #{idx}: no faculty account available")
            continue

        start_time, end_time = slot
        section = item.section.strip() or "CSE-3A"
        room_node_id = _resolve_room_node(item.room)

        existing_tt = db.scalar(
            select(TimetableEntry).where(
                TimetableEntry.section == section,
                TimetableEntry.day_of_week == day,
                TimetableEntry.start_time == start_time,
            )
        )
        if existing_tt is None:
            db.add(
                TimetableEntry(
                    section=section,
                    course_id=course.id,
                    faculty_id=faculty.id,
                    day_of_week=day,
                    start_time=start_time,
                    end_time=end_time,
                    room_node_id=room_node_id,
                    status=TimetableStatus.scheduled,
                )
            )
        else:
            existing_tt.course_id = course.id
            existing_tt.faculty_id = faculty.id
            existing_tt.end_time = end_time
            existing_tt.room_node_id = room_node_id
            existing_tt.status = TimetableStatus.scheduled
        written.timetable_entries += 1

    # 3. Attendance records (upsert by student_id + course_id)
    base_date = date(2026, 9, 1)
    for idx, item in enumerate(data.attendance_records, start=1):
        student = lookups["students"].get(item.student_roll.strip().upper())
        course = lookups["courses"].get(item.subject_code.strip().upper())
        if student is None:
            warnings.append(f"Skipped attendance #{idx}: unknown student_roll '{item.student_roll}'")
            continue
        if course is None:
            warnings.append(f"Skipped attendance #{idx}: unknown subject_code '{item.subject_code}'")
            continue
        if item.classes_attended > item.classes_held:
            warnings.append(f"Skipped attendance #{idx}: classes_attended > classes_held")
            continue

        db.execute(
            delete(AttendanceRecord).where(
                AttendanceRecord.student_id == student.id,
                AttendanceRecord.course_id == course.id,
            )
        )
        db.flush()
        records = [
            AttendanceRecord(
                student_id=student.id,
                course_id=course.id,
                date=base_date + timedelta(days=i),
                present=(i < item.classes_attended),
                marked_by=current_user.id,
            )
            for i in range(item.classes_held)
        ]
        if records:
            db.add_all(records)
        written.attendance_records += 1

    # 4. Events (upsert by title + event_date)
    for idx, item in enumerate(data.events, start=1):
        ev_date = _parse_date_flexible(item.date)
        title = item.title.strip()
        if ev_date is None or not title:
            warnings.append(f"Skipped event #{idx}: invalid title or date '{item.date}'")
            continue
        existing_ev = db.scalar(
            select(CampusEvent).where(CampusEvent.title == title, CampusEvent.event_date == ev_date)
        )
        if existing_ev is None:
            db.add(
                CampusEvent(
                    kind="event",
                    title=title,
                    description=item.description.strip(),
                    event_date=ev_date,
                    venue=item.venue.strip(),
                    target="all",
                    created_by=current_user.id,
                )
            )
        else:
            existing_ev.description = item.description.strip()
            existing_ev.venue = item.venue.strip()
        written.events += 1

    # 5. Assignments (upsert by course_id + title)
    for idx, item in enumerate(data.assignments, start=1):
        course = lookups["courses"].get(item.subject_code.strip().upper())
        due = _parse_date_flexible(item.due_date)
        title = item.title.strip()
        if course is None:
            warnings.append(f"Skipped assignment #{idx}: unknown subject_code '{item.subject_code}'")
            continue
        if due is None or not title:
            warnings.append(f"Skipped assignment #{idx}: invalid due_date '{item.due_date}'")
            continue

        deadline_dt = datetime(due.year, due.month, due.day, 23, 59, tzinfo=timezone.utc)
        faculty = lookups["faculty_list"][0] if lookups["faculty_list"] else current_user
        existing_assign = db.scalar(
            select(Assignment).where(Assignment.course_id == course.id, Assignment.title == title)
        )
        if existing_assign is None:
            db.add(
                Assignment(
                    course_id=course.id,
                    faculty_id=faculty.id,
                    title=title,
                    description=item.description.strip() or title,
                    deadline=deadline_dt,
                )
            )
        else:
            existing_assign.description = item.description.strip() or title
            existing_assign.deadline = deadline_dt
        written.assignments += 1

    # 6. Services (upsert by case-insensitive name or slugified id)
    existing_services = db.scalars(select(Service)).all()
    svc_by_name = {s.name.strip().lower(): s for s in existing_services}
    for idx, item in enumerate(data.services, start=1):
        office = _match_office(lookups, item.office_name)
        name = item.name.strip()
        if office is None or not name:
            warnings.append(f"Skipped service #{idx}: unknown office '{item.office_name}'")
            continue
        existing_svc = svc_by_name.get(name.lower()) or db.get(Service, _slugify_id(name))
        if existing_svc is None:
            svc = Service(
                id=_slugify_id(name),
                name=name,
                description=item.description.strip() or name,
                category=payload.category or "General",
                required_documents=item.required_documents,
                procedure_steps=[],
                fee="See circular",
                processing_time="See circular",
                office_id=office.id,
            )
            db.add(svc)
            svc_by_name[name.lower()] = svc
        else:
            existing_svc.description = item.description.strip() or existing_svc.description
            existing_svc.office_id = office.id
            if item.required_documents:
                existing_svc.required_documents = item.required_documents
        written.services += 1

    # 7. RAG Ingestion (approved Document + FAISS index)
    cached = pop_cached_pdf(payload.import_id)
    if cached is not None:
        orig_name, raw_bytes = cached
        stored_name, safe_orig, content_type = save_document_bytes(orig_name, raw_bytes)
    else:
        txt_name = f"{Path(payload.filename or 'imported').stem}.txt"
        stored_name, safe_orig, content_type = save_document_bytes(
            txt_name, payload.extracted_text.encode("utf-8")
        )

    doc_title = payload.title.strip()
    existing_doc = db.scalar(select(Document).where(Document.title == doc_title))
    if existing_doc is None:
        doc = Document(
            title=doc_title,
            category=payload.category or "Circular",
            source=safe_orig,
            doc_date=payload.doc_date,
            office_id=None,
            course_id=None,
            description=payload.extracted_text[:180],
            target="all",
            original_filename=safe_orig,
            content_type=content_type,
            file_path=stored_name,
            content_text=payload.extracted_text,
            status=DocumentStatus.approved,
            created_by=current_user.id,
        )
        db.add(doc)
        db.flush()
        chunks_indexed = ingest_document(db, doc)
    else:
        existing_doc.content_text = payload.extracted_text
        existing_doc.doc_date = payload.doc_date
        existing_doc.file_path = stored_name
        existing_doc.original_filename = safe_orig
        existing_doc.content_type = content_type
        existing_doc.status = DocumentStatus.approved
        db.execute(delete(DocumentChunk).where(DocumentChunk.document_id == existing_doc.id))
        db.flush()
        faiss_store.rebuild_from_db(db)
        chunks_indexed = ingest_document(db, existing_doc)
        doc = existing_doc

    # 8. Audit Log
    db.add(
        AuditLog(
            user_id=current_user.id,
            action="pdf_import_confirmed",
            detail=(
                f"by={current_user.email} file={payload.filename} doc={doc.id} "
                f"counts=notices:{written.notices},tt:{written.timetable_entries},"
                f"att:{written.attendance_records},events:{written.events},"
                f"assign:{written.assignments},svc:{written.services}"
            ),
        )
    )
    db.commit()

    return PdfImportConfirmResponse(
        status="imported",
        filename=payload.filename,
        document_id=doc.id,
        document_title=doc.title,
        chunks_indexed=chunks_indexed,
        written_counts=written,
        warnings=warnings,
    )
