from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_current_user, require_role
from app.models.academics import (
    Assignment,
    AttendanceRecord,
    Course,
    Notice,
    NoticePriority,
    NoticeRead,
    Notification,
    TimetableEntry,
)
from app.models.user import AuditLog, User, UserRole
from app.schemas.academics import (
    AssignmentCreateRequest,
    AssignmentOut,
    AttendanceMarkRequest,
    AttendanceMarkResponse,
    AttendanceMeOut,
    NoticeCreateRequest,
    NoticeOut,
    NoticeReceiptsOut,
    NotificationOut,
    SectionStudentAttendanceOut,
    TimetableChangeRequest,
    TimetableEntryOut,
    UnreadCountOut,
)
from app.services.academics import (
    build_student_attendance,
    get_section_students,
    get_targeted_users,
    is_user_targeted,
    notify_users,
    resolve_student_section,
)

router = APIRouter(tags=["academics"])


def _format_timetable(db: Session, entries: list[TimetableEntry]) -> list[TimetableEntryOut]:
    courses = {c.id: c for c in db.scalars(select(Course)).all()}
    users = {u.id: u for u in db.scalars(select(User)).all()}
    out = []
    for e in entries:
        c = courses.get(e.course_id)
        f = users.get(e.faculty_id)
        out.append(
            TimetableEntryOut(
                id=e.id,
                section=e.section,
                course_id=e.course_id,
                course_code=c.code if c else e.course_id,
                course_name=c.name if c else e.course_id,
                faculty_id=e.faculty_id,
                faculty_name=f.name if f else "Faculty",
                day_of_week=e.day_of_week,
                start_time=e.start_time,
                end_time=e.end_time,
                room_node_id=e.room_node_id,
                status=e.status,
            )
        )
    return out


@router.get("/api/timetable/me", response_model=list[TimetableEntryOut])
def get_my_timetable(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TimetableEntryOut]:
    if current_user.role == UserRole.faculty:
        entries = db.scalars(
            select(TimetableEntry).where(TimetableEntry.faculty_id == current_user.id)
        ).all()
    else:
        sec = resolve_student_section(current_user) or "CSE-3A"
        entries = db.scalars(
            select(TimetableEntry).where(TimetableEntry.section == sec)
        ).all()
    return _format_timetable(db, list(entries))


@router.post("/api/timetable/change", response_model=TimetableEntryOut)
def change_timetable_entry(
    payload: TimetableChangeRequest,
    current_user: User = Depends(require_role(UserRole.faculty, UserRole.management)),
    db: Session = Depends(get_db),
) -> TimetableEntryOut:
    entry = db.get(TimetableEntry, payload.entry_id)
    if entry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Timetable entry not found")

    if payload.room_node_id is not None:
        entry.room_node_id = payload.room_node_id
    if payload.start_time is not None:
        entry.start_time = payload.start_time
    if payload.end_time is not None:
        entry.end_time = payload.end_time
    if payload.status is not None:
        entry.status = payload.status

    students = get_section_students(db, entry.section)
    course = db.get(Course, entry.course_id)
    cname = course.name if course else entry.course_id
    msg = f"{cname} ({entry.day_of_week} {entry.start_time}) status: {entry.status.value}, room: {entry.room_node_id}."
    if payload.reason:
        msg += f" Reason: {payload.reason}"

    notify_users(
        db,
        [s.id for s in students],
        notif_type="timetable_change",
        title=f"Timetable Update: {cname}",
        body=msg,
        related_id=entry.id,
    )
    db.add(
        AuditLog(
            user_id=current_user.id,
            action="timetable_change",
            detail=f"entry={entry.id} section={entry.section} status={entry.status.value}",
        )
    )
    db.commit()
    db.refresh(entry)
    return _format_timetable(db, [entry])[0]


@router.get("/api/attendance/me", response_model=AttendanceMeOut)
def get_my_attendance(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AttendanceMeOut:
    data = build_student_attendance(db, current_user.id)
    return AttendanceMeOut(**data)


@router.post("/api/attendance/mark", response_model=AttendanceMarkResponse)
def mark_attendance_bulk(
    payload: AttendanceMarkRequest,
    current_user: User = Depends(require_role(UserRole.faculty)),
    db: Session = Depends(get_db),
) -> AttendanceMarkResponse:
    course = db.get(Course, payload.course_id)
    if course is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    student_ids = [r.student_id for r in payload.records]
    existing_records = db.scalars(
        select(AttendanceRecord).where(
            AttendanceRecord.course_id == payload.course_id,
            AttendanceRecord.date == payload.date,
            AttendanceRecord.student_id.in_(student_ids),
        )
    ).all()
    existing_map = {rec.student_id: rec for rec in existing_records}

    # Pre-fetch all attendance records for these students in this course to detect newly <75%
    all_course_recs = db.scalars(
        select(AttendanceRecord).where(
            AttendanceRecord.course_id == payload.course_id,
            AttendanceRecord.student_id.in_(student_ids),
        )
    ).all()
    stats_before: dict[str, list[int]] = {}
    for rec in all_course_recs:
        att, tot = stats_before.get(rec.student_id, [0, 0])
        stats_before[rec.student_id] = [att + (1 if rec.present else 0), tot + 1]

    inserted = 0
    updated = 0
    newly_below_ids: list[str] = []

    for item in payload.records:
        old_att, old_tot = stats_before.get(item.student_id, [0, 0])
        was_below = old_tot > 0 and (old_att / old_tot) < 0.75

        if item.student_id in existing_map:
            rec = existing_map[item.student_id]
            new_att = old_att - (1 if rec.present else 0) + (1 if item.present else 0)
            new_tot = old_tot
            rec.present = item.present
            rec.marked_by = current_user.id
            updated += 1
        else:
            db.add(
                AttendanceRecord(
                    student_id=item.student_id,
                    course_id=payload.course_id,
                    date=payload.date,
                    present=item.present,
                    marked_by=current_user.id,
                )
            )
            new_att = old_att + (1 if item.present else 0)
            new_tot = old_tot + 1
            inserted += 1

        is_now_below = new_tot > 0 and (new_att / new_tot) < 0.75
        if is_now_below and not was_below:
            newly_below_ids.append(item.student_id)

    if newly_below_ids:
        notify_users(
            db,
            newly_below_ids,
            notif_type="low_attendance",
            title=f"Low Attendance Alert: {course.code}",
            body=f"Your attendance in {course.name} ({course.code}) has dropped below 75%.",
            related_id=course.id,
        )

    db.commit()
    return AttendanceMarkResponse(
        course_id=payload.course_id,
        date=payload.date.isoformat(),
        inserted=inserted,
        updated=updated,
        newly_below_75_notified=len(newly_below_ids),
    )


@router.get("/api/attendance/section/{section}", response_model=list[SectionStudentAttendanceOut])
def get_section_attendance(
    section: str,
    _: User = Depends(require_role(UserRole.faculty, UserRole.management)),
    db: Session = Depends(get_db),
) -> list[SectionStudentAttendanceOut]:
    students = get_section_students(db, section)
    if not students:
        return []
    s_ids = [s.id for s in students]
    records = db.scalars(
        select(AttendanceRecord).where(AttendanceRecord.student_id.in_(s_ids))
    ).all()
    counts: dict[str, list[int]] = {}
    for rec in records:
        att, tot = counts.get(rec.student_id, [0, 0])
        counts[rec.student_id] = [att + (1 if rec.present else 0), tot + 1]

    out = []
    for s in sorted(students, key=lambda u: u.email):
        att, tot = counts.get(s.id, [0, 0])
        pct = round((att / tot) * 100.0, 2) if tot > 0 else 0.0
        out.append(
            SectionStudentAttendanceOut(
                student_id=s.id,
                name=s.name,
                email=s.email,
                overall_percent=pct,
            )
        )
    return out


@router.get("/api/notices", response_model=list[NoticeOut])
def list_notices(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[NoticeOut]:
    notices = db.scalars(select(Notice).order_by(Notice.created_at.desc())).all()
    read_ids = set(
        db.scalars(
            select(NoticeRead.notice_id).where(NoticeRead.user_id == current_user.id)
        ).all()
    )
    out = []
    for n in notices:
        if current_user.role in (UserRole.management, UserRole.admin) or is_user_targeted(current_user, n.target):
            out.append(
                NoticeOut(
                    id=n.id,
                    title=n.title,
                    body=n.body,
                    category=n.category,
                    priority=n.priority,
                    author_id=n.author_id,
                    author_role=n.author_role,
                    target=n.target,
                    created_at=n.created_at,
                    is_read=n.id in read_ids,
                )
            )
    return out


@router.post("/api/notices", response_model=NoticeOut, status_code=status.HTTP_201_CREATED)
def create_notice(
    payload: NoticeCreateRequest,
    current_user: User = Depends(
        require_role(UserRole.faculty, UserRole.management, UserRole.admin)
    ),
    db: Session = Depends(get_db),
) -> NoticeOut:
    notice = Notice(
        title=payload.title,
        body=payload.body,
        category=payload.category,
        priority=payload.priority,
        author_id=current_user.id,
        author_role=current_user.role.value,
        target=payload.target,
    )
    db.add(notice)
    db.flush()

    if payload.priority == NoticePriority.emergency:
        targeted = get_targeted_users(db, payload.target)
        notify_users(
            db,
            [u.id for u in targeted],
            notif_type="emergency_notice",
            title=f"EMERGENCY: {payload.title}",
            body=payload.body,
            related_id=notice.id,
        )

    db.commit()
    db.refresh(notice)
    return NoticeOut(
        id=notice.id,
        title=notice.title,
        body=notice.body,
        category=notice.category,
        priority=notice.priority,
        author_id=notice.author_id,
        author_role=notice.author_role,
        target=notice.target,
        created_at=notice.created_at,
        is_read=False,
    )


@router.post("/api/notices/{notice_id}/read")
def mark_notice_read(
    notice_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    notice = db.get(Notice, notice_id)
    if notice is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notice not found")

    existing = db.scalar(
        select(NoticeRead).where(
            NoticeRead.notice_id == notice_id,
            NoticeRead.user_id == current_user.id,
        )
    )
    if existing is None:
        db.add(NoticeRead(notice_id=notice_id, user_id=current_user.id))
        db.commit()
    return {"status": "read"}


@router.get("/api/notices/{notice_id}/receipts", response_model=NoticeReceiptsOut)
def get_notice_receipts(
    notice_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NoticeReceiptsOut:
    notice = db.get(Notice, notice_id)
    if notice is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notice not found")

    if (
        current_user.id != notice.author_id
        and current_user.role not in (UserRole.management, UserRole.admin)
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized")

    targeted = get_targeted_users(db, notice.target)
    total_targeted = len(targeted)
    reads = db.scalars(
        select(NoticeRead.user_id).where(NoticeRead.notice_id == notice_id)
    ).all()
    read_count = len(set(reads))
    pct = round((read_count / total_targeted) * 100.0, 2) if total_targeted > 0 else 0.0
    return NoticeReceiptsOut(
        notice_id=notice_id,
        total_targeted=total_targeted,
        read_count=read_count,
        percent_read=pct,
    )


@router.get("/api/notifications", response_model=list[NotificationOut])
def list_notifications(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[NotificationOut]:
    notifs = db.scalars(
        select(Notification)
        .where(Notification.user_id == current_user.id)
        .order_by(Notification.is_read.asc(), Notification.created_at.desc())
    ).all()
    return [NotificationOut.model_validate(n) for n in notifs]


@router.post("/api/notifications/{notif_id}/read")
def mark_notification_read(
    notif_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    notif = db.get(Notification, notif_id)
    if notif is None or notif.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
    notif.is_read = True
    db.commit()
    return {"status": "read"}


@router.get("/api/notifications/unread-count", response_model=UnreadCountOut)
def get_unread_count(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UnreadCountOut:
    notifs = db.scalars(
        select(Notification.id).where(
            Notification.user_id == current_user.id,
            Notification.is_read.is_(False),
        )
    ).all()
    return UnreadCountOut(unread_count=len(notifs))


@router.get("/api/assignments", response_model=list[AssignmentOut])
def list_assignments(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[AssignmentOut]:
    courses = {c.id: c for c in db.scalars(select(Course)).all()}
    if current_user.role == UserRole.faculty:
        items = db.scalars(
            select(Assignment).where(Assignment.faculty_id == current_user.id)
        ).all()
    else:
        sec = resolve_student_section(current_user) or "CSE-3A"
        sec_course_ids = set(
            db.scalars(
                select(TimetableEntry.course_id).where(TimetableEntry.section == sec)
            ).all()
        )
        items = db.scalars(
            select(Assignment).where(Assignment.course_id.in_(sec_course_ids))
        ).all()

    return [
        AssignmentOut(
            id=a.id,
            course_id=a.course_id,
            course_code=courses[a.course_id].code if a.course_id in courses else a.course_id,
            course_name=courses[a.course_id].name if a.course_id in courses else a.course_id,
            faculty_id=a.faculty_id,
            title=a.title,
            description=a.description,
            deadline=a.deadline,
            created_at=a.created_at,
        )
        for a in items
    ]


@router.post("/api/assignments", response_model=AssignmentOut, status_code=status.HTTP_201_CREATED)
def create_assignment(
    payload: AssignmentCreateRequest,
    current_user: User = Depends(require_role(UserRole.faculty)),
    db: Session = Depends(get_db),
) -> AssignmentOut:
    course = db.get(Course, payload.course_id)
    if course is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    assignment = Assignment(
        course_id=payload.course_id,
        faculty_id=current_user.id,
        title=payload.title,
        description=payload.description,
        deadline=payload.deadline,
    )
    db.add(assignment)
    db.commit()
    db.refresh(assignment)
    return AssignmentOut(
        id=assignment.id,
        course_id=assignment.course_id,
        course_code=course.code,
        course_name=course.name,
        faculty_id=assignment.faculty_id,
        title=assignment.title,
        description=assignment.description,
        deadline=assignment.deadline,
        created_at=assignment.created_at,
    )
