import re
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.rate_limit import limiter, write_limit
from app.core.security import get_current_user, require_role
from app.models.academics import (
    Assignment,
    AssignmentCompletion,
    CampusEvent,
    ScheduledTest,
    AttendanceRecord,
    Course,
    Notice,
    NoticePriority,
    NoticeRead,
    Notification,
    TimetableEntry,
    TimetableStatus,
)
from app.models.user import AuditLog, User, UserRole
from app.schemas.academics import (
    AssignmentCompletionRequest,
    CampusEventCreate,
    CampusEventOut,
    ScheduledTestCreate,
    ScheduledTestOut,
    AssignmentCreateRequest,
    AssignmentOut,
    AssignmentUpdateRequest,
    AttendanceCalcOut,
    AttendanceMarkRequest,
    AttendanceMarkResponse,
    AttendanceMeOut,
    MarkAllReadOut,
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
    classify_assignment_deadline,
    compute_classes_needed,
    compute_safe_to_skip_for_threshold,
    get_section_students,
    get_targeted_users,
    is_below_threshold,
    is_user_targeted,
    notify_users,
    resolve_student_section,
)
from app.services.navigation import get_campus_graph, get_room_display_info

router = APIRouter(tags=["academics"])


def _format_timetable(db: Session, entries: list[TimetableEntry]) -> list[TimetableEntryOut]:
    courses = {c.id: c for c in db.scalars(select(Course)).all()}
    users = {u.id: u for u in db.scalars(select(User)).all()}
    graph = get_campus_graph()
    out = []
    for e in entries:
        c = courses.get(e.course_id)
        f = users.get(e.faculty_id)
        room_name, room_building, room_floor, navigable = get_room_display_info(graph, e.room_node_id)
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
                room_name=room_name,
                room_building=room_building,
                room_floor=room_floor,
                navigable=navigable,
                status=e.status,
            )
        )
    return out


def _build_assignment_out(
    a: Assignment,
    courses: dict[str, Course],
    users: dict[str, User],
    completion: AssignmentCompletion | None,
    now: datetime,
) -> AssignmentOut:
    c = courses.get(a.course_id)
    fac = users.get(a.faculty_id)
    is_completed = completion is not None
    dl_status = classify_assignment_deadline(a.deadline, is_completed=is_completed, now=now)
    return AssignmentOut(
        id=a.id,
        course_id=a.course_id,
        course_code=c.code if c else a.course_id,
        course_name=c.name if c else a.course_id,
        faculty_id=a.faculty_id,
        faculty_name=fac.name if fac else "Faculty",
        title=a.title,
        description=a.description,
        deadline=a.deadline,
        created_at=a.created_at,
        is_completed=is_completed,
        completed_at=completion.completed_at if completion else None,
        deadline_status=dl_status,
    )


@router.get("/api/timetable/me", response_model=list[TimetableEntryOut])
def get_my_timetable(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TimetableEntryOut]:
    if current_user.role == UserRole.faculty:
        entries = db.scalars(
            select(TimetableEntry).where(TimetableEntry.faculty_id == current_user.id)
        ).all()
    elif current_user.role in (UserRole.management, UserRole.admin):
        entries = db.scalars(select(TimetableEntry)).all()
    else:
        sec = resolve_student_section(current_user)
        if not sec:
            return []
        entries = db.scalars(
            select(TimetableEntry).where(TimetableEntry.section == sec)
        ).all()
    return _format_timetable(db, list(entries))


@router.post("/api/timetable/change", response_model=TimetableEntryOut)
@limiter.limit(write_limit)
def change_timetable_entry(request: Request, 
    payload: TimetableChangeRequest,
    current_user: User = Depends(require_role(UserRole.faculty, UserRole.management)),
    db: Session = Depends(get_db),
) -> TimetableEntryOut:
    entry = db.get(TimetableEntry, payload.entry_id)
    if entry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Timetable entry not found")

    # Enforce faculty ownership: faculty may modify only their assigned timetable slots
    if current_user.role == UserRole.faculty and entry.faculty_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to modify another faculty member's timetable entry",
        )

    for _t in (payload.start_time, payload.end_time):
        if _t is not None and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", _t):
            raise HTTPException(status_code=422, detail="Time must be HH:MM (24h)")
    _new_start = payload.start_time or entry.start_time
    _new_end = payload.end_time or entry.end_time
    if _new_start >= _new_end:
        raise HTTPException(status_code=422, detail="start_time must be before end_time")
    graph = get_campus_graph()
    if payload.room_node_id is not None and payload.room_node_id not in graph.nodes:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unknown room_node_id: '{payload.room_node_id}'",
        )

    old_room_id = entry.room_node_id
    old_room_name, _, _, _ = get_room_display_info(graph, old_room_id)
    old_start = entry.start_time
    old_end = entry.end_time
    old_status = entry.status.value

    if payload.room_node_id is not None:
        entry.room_node_id = payload.room_node_id
    if payload.start_time is not None:
        entry.start_time = payload.start_time
    if payload.end_time is not None:
        entry.end_time = payload.end_time

    time_or_room_changed = (
        entry.room_node_id != old_room_id
        or entry.start_time != old_start
        or entry.end_time != old_end
    )
    if payload.status is not None:
        entry.status = payload.status
    elif time_or_room_changed:
        entry.status = TimetableStatus.changed

    new_room_name, _, _, _ = get_room_display_info(graph, entry.room_node_id)
    students = get_section_students(db, entry.section)
    course = db.get(Course, entry.course_id)
    cname = f"{course.code} — {course.name}" if course else entry.course_id
    msg = (
        f"{cname} ({entry.day_of_week}): "
        f"Time {old_start}–{old_end} → {entry.start_time}–{entry.end_time} | "
        f"Room {old_room_name} → {new_room_name} | "
        f"Status {old_status} → {entry.status.value}."
    )
    if payload.reason:
        msg += f" Reason: {payload.reason}"

    notify_users(
        db,
        [s.id for s in students],
        notif_type="timetable_change",
        title=f"Timetable Update: {course.code if course else entry.course_id}",
        body=msg,
        related_id=entry.id,
    )
    db.add(
        AuditLog(
            user_id=current_user.id,
            action="timetable_change",
            detail=(
                f"entry={entry.id} section={entry.section} "
                f"time={old_start}-{old_end}->{entry.start_time}-{entry.end_time} "
                f"room={old_room_id}->{entry.room_node_id} "
                f"status={old_status}->{entry.status.value}"
            ),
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


@router.get("/api/attendance/calculate", response_model=AttendanceCalcOut)
def calculate_attendance(
    attended: int = Query(..., ge=0),
    total: int = Query(..., ge=0),
    threshold: int = Query(default=75, ge=1, le=99),
    _: User = Depends(get_current_user),
) -> AttendanceCalcOut:
    if attended > total:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Attended classes cannot exceed total classes",
        )
    if total == 0:
        return AttendanceCalcOut(
            attended=0,
            total=0,
            threshold=threshold,
            percent=0.0,
            meets_threshold=False,
            classes_needed=0,
            safe_to_skip=0,
            message="No classes recorded yet. Start attending classes to calculate your standing.",
        )

    pct = round((attended / total) * 100.0, 2)
    meets = not is_below_threshold(attended, total, threshold)
    needed = compute_classes_needed(attended, total, threshold)
    skip = compute_safe_to_skip_for_threshold(attended, total, threshold)

    if not meets:
        msg = (
            f"Below {threshold}% ({pct}%). Attend the next {needed} consecutive class(es) "
            f"to reach at least {threshold}%."
        )
    elif skip > 0:
        msg = (
            f"At {pct}% (meets {threshold}%). You have a buffer of up to {skip} upcoming "
            f"class(es) while staying at or above {threshold}%."
        )
    else:
        msg = (
            f"At {pct}% — right on the {threshold}% threshold. Missing the next class "
            f"would drop attendance below {threshold}%."
        )

    return AttendanceCalcOut(
        attended=attended,
        total=total,
        threshold=threshold,
        percent=pct,
        meets_threshold=meets,
        classes_needed=needed,
        safe_to_skip=skip,
        message=msg,
    )


@router.post("/api/attendance/mark", response_model=AttendanceMarkResponse)
@limiter.limit(write_limit)
def mark_attendance_bulk(request: Request, 
    payload: AttendanceMarkRequest,
    current_user: User = Depends(require_role(UserRole.faculty)),
    db: Session = Depends(get_db),
) -> AttendanceMarkResponse:
    course = db.get(Course, payload.course_id)
    if course is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")
    if not payload.records:
        raise HTTPException(status_code=422, detail="records must not be empty")
    if payload.date > date.today():
        raise HTTPException(status_code=422, detail="Cannot mark attendance for a future date")
    _ids = [r.student_id for r in payload.records]
    if len(set(_ids)) != len(_ids):
        raise HTTPException(status_code=422, detail="Duplicate student_id in records")
    _students = {u.id: u for u in db.scalars(select(User).where(User.id.in_(_ids))).all()}
    _bad = [i for i in _ids if i not in _students or _students[i].role != UserRole.student]
    if _bad:
        raise HTTPException(status_code=422, detail=f"Unknown or non-student ids: {_bad[:5]}")
    _teaches = db.scalar(select(TimetableEntry.id).where(
        TimetableEntry.faculty_id == current_user.id, TimetableEntry.course_id == payload.course_id))
    if _teaches is None:
        raise HTTPException(status_code=403, detail="You are not assigned to teach this course")

    student_ids = [r.student_id for r in payload.records]
    existing_records = db.scalars(
        select(AttendanceRecord).where(
            AttendanceRecord.course_id == payload.course_id,
            AttendanceRecord.date == payload.date,
            AttendanceRecord.student_id.in_(student_ids),
        )
    ).all()
    existing_map = {rec.student_id: rec for rec in existing_records}

    # Pre-fetch all attendance records for these students in this course to detect threshold crossings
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
    newly_below_75_ids: list[str] = []
    newly_below_65_ids: list[str] = []

    for item in payload.records:
        old_att, old_tot = stats_before.get(item.student_id, [0, 0])
        was_below_75 = is_below_threshold(old_att, old_tot, 75)
        was_below_65 = is_below_threshold(old_att, old_tot, 65)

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

        now_below_75 = is_below_threshold(new_att, new_tot, 75)
        now_below_65 = is_below_threshold(new_att, new_tot, 65)
        if now_below_65 and not was_below_65:
            newly_below_65_ids.append(item.student_id)
        elif now_below_75 and not was_below_75:
            newly_below_75_ids.append(item.student_id)

    notified_count = 0
    if newly_below_75_ids:
        notified_count += notify_users(
            db,
            newly_below_75_ids,
            notif_type="low_attendance",
            title=f"Low Attendance Alert: {course.code}",
            body=f"Your attendance in {course.name} ({course.code}) has dropped below 75%.",
            related_id=course.id,
            deduplicate_unread=True,
        )
    if newly_below_65_ids:
        notified_count += notify_users(
            db,
            newly_below_65_ids,
            notif_type="critical_attendance",
            title=f"Critical Attendance Alert: {course.code}",
            body=f"Your attendance in {course.name} ({course.code}) has dropped below 65% (detention risk).",
            related_id=course.id,
            deduplicate_unread=True,
        )

    db.add(AuditLog(user_id=current_user.id, action="attendance_marked",
                    detail=f"course={payload.course_id} date={payload.date} records={len(payload.records)}"))
    db.commit()
    return AttendanceMarkResponse(
        course_id=payload.course_id,
        date=payload.date.isoformat(),
        inserted=inserted,
        updated=updated,
        newly_below_75_notified=notified_count,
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
                attended=att,
                total=tot,
                risk_level=("critical" if tot and pct < 65 else "at_risk" if tot and pct < 75 else "safe"),
            )
        )
    return out


def _notice_matches_date(created_at: datetime, target_date: date) -> bool:
    dt = created_at if created_at.tzinfo is not None else created_at.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).date() == target_date


@router.get("/api/notices", response_model=list[NoticeOut])
def list_notices(
    today_only: bool = Query(default=False),
    target_date: date | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[NoticeOut]:
    notices = db.scalars(select(Notice).order_by(Notice.created_at.desc())).all()
    read_ids = set(
        db.scalars(
            select(NoticeRead.notice_id).where(NoticeRead.user_id == current_user.id)
        ).all()
    )
    ref_date = target_date or datetime.now(timezone.utc).date()
    out = []
    for n in notices:
        authorized = (
            current_user.role in (UserRole.management, UserRole.admin)
            or n.author_id == current_user.id
            or is_user_targeted(current_user, n.target)
        )
        if not authorized:
            continue
        if today_only and not _notice_matches_date(n.created_at, ref_date):
            continue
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


@router.get("/api/notices/{notice_id}", response_model=NoticeOut)
def get_notice(
    notice_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NoticeOut:
    notice = db.get(Notice, notice_id)
    if notice is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notice not found")
    if (
        current_user.role not in (UserRole.management, UserRole.admin)
        and notice.author_id != current_user.id
        and not is_user_targeted(current_user, notice.target)
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to view this notice")
    is_read = (
        db.scalar(
            select(NoticeRead.id).where(
                NoticeRead.notice_id == notice_id,
                NoticeRead.user_id == current_user.id,
            )
        )
        is not None
    )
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
        is_read=is_read,
    )


@router.post("/api/notices", response_model=NoticeOut, status_code=status.HTTP_201_CREATED)
@limiter.limit(write_limit)
def create_notice(request: Request, 
    payload: NoticeCreateRequest,
    current_user: User = Depends(
        require_role(UserRole.faculty, UserRole.management, UserRole.admin)
    ),
    db: Session = Depends(get_db),
) -> NoticeOut:
    _t = payload.target.strip()
    if not (_t == "all" or re.fullmatch(r"(section|department):[A-Za-z0-9\- ]+", _t)
            or _t in ("role:student", "role:faculty", "role:management")):
        raise HTTPException(status_code=422, detail="target must be all, section:<code>, department:<code> or role:<role>")
    if current_user.role == UserRole.faculty and payload.priority == NoticePriority.emergency and _t == "all":
        raise HTTPException(status_code=403, detail="Faculty emergency notices must target a section/department; campus-wide emergency is management/admin only")
    if not get_targeted_users(db, _t):
        raise HTTPException(status_code=422, detail="target matches no active users")
    notice = Notice(
        title=payload.title,
        body=payload.body,
        category=payload.category,
        priority=payload.priority,
        author_id=current_user.id,
        author_role=current_user.role.value,
        target=_t,
    )
    db.add(notice)
    db.flush()

    targeted = [u for u in get_targeted_users(db, _t) if u.id != current_user.id]
    _emg = payload.priority == NoticePriority.emergency
    notify_users(
        db,
        [u.id for u in targeted],
        notif_type="emergency_notice" if _emg else "notice",
        title=(f"EMERGENCY: {payload.title}" if _emg else payload.title),
        body=payload.body,
        related_id=notice.id,
    )
    db.add(AuditLog(user_id=current_user.id,
                    action="emergency_notice_published" if _emg else "notice_published",
                    detail=f"notice={notice.id} category={payload.category} target={_t}"))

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

    if (
        current_user.role not in (UserRole.management, UserRole.admin)
        and not is_user_targeted(current_user, notice.target)
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not authorized to mark this notice as read",
        )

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

    targeted = [u for u in get_targeted_users(db, notice.target) if u.id != notice.author_id]
    total_targeted = len(targeted)
    targeted_ids = {u.id for u in targeted}
    reads = db.scalars(
        select(NoticeRead.user_id).where(NoticeRead.notice_id == notice_id)
    ).all()
    read_count = len(set(reads) & targeted_ids)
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


@router.post("/api/notifications/read-all", response_model=MarkAllReadOut)
def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MarkAllReadOut:
    unread = db.scalars(
        select(Notification).where(
            Notification.user_id == current_user.id,
            Notification.is_read.is_(False),
        )
    ).all()
    for n in unread:
        n.is_read = True
    if unread:
        db.commit()
    return MarkAllReadOut(updated=len(unread), unread_count=0)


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
    users = {u.id: u for u in db.scalars(select(User)).all()}
    if current_user.role == UserRole.faculty:
        items = db.scalars(
            select(Assignment)
            .where(Assignment.faculty_id == current_user.id)
            .order_by(Assignment.deadline.asc())
        ).all()
    elif current_user.role in (UserRole.management, UserRole.admin):
        items = db.scalars(select(Assignment).order_by(Assignment.deadline.asc())).all()
    else:
        sec = resolve_student_section(current_user)
        if not sec:
            return []
        sec_course_ids = set(
            db.scalars(
                select(TimetableEntry.course_id).where(TimetableEntry.section == sec)
            ).all()
        )
        if not sec_course_ids:
            return []
        items = db.scalars(
            select(Assignment)
            .where(Assignment.course_id.in_(sec_course_ids))
            .order_by(Assignment.deadline.asc())
        ).all()

    completions = {
        comp.assignment_id: comp
        for comp in db.scalars(
            select(AssignmentCompletion).where(AssignmentCompletion.student_id == current_user.id)
        ).all()
    }
    now = datetime.now(timezone.utc)
    return [
        _build_assignment_out(a, courses, users, completions.get(a.id), now)
        for a in items
    ]


@router.post("/api/assignments", response_model=AssignmentOut, status_code=status.HTTP_201_CREATED)
@limiter.limit(write_limit)
def create_assignment(request: Request, 
    payload: AssignmentCreateRequest,
    current_user: User = Depends(require_role(UserRole.faculty)),
    db: Session = Depends(get_db),
) -> AssignmentOut:
    course = db.get(Course, payload.course_id)
    if course is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    if db.scalar(select(TimetableEntry.id).where(
        TimetableEntry.faculty_id == current_user.id, TimetableEntry.course_id == payload.course_id)) is None:
        raise HTTPException(status_code=403, detail="You are not assigned to teach this course")
    assignment = Assignment(
        course_id=payload.course_id,
        faculty_id=current_user.id,
        title=payload.title,
        description=payload.description,
        deadline=payload.deadline,
    )
    db.add(assignment)
    db.flush()
    _sections = set(db.scalars(select(TimetableEntry.section).where(
        TimetableEntry.course_id == payload.course_id)).all())
    _sids = [s.id for sec in _sections for s in get_section_students(db, sec)]
    if _sids:
        notify_users(db, _sids, notif_type="assignment_created",
                     title=f"New Assignment: {course.code}",
                     body=f"{payload.title} — due {payload.deadline.isoformat()}",
                     related_id=assignment.id)
    db.add(AuditLog(user_id=current_user.id, action="assignment_created",
                    detail=f"assignment={assignment.id} course={payload.course_id}"))
    db.commit()
    db.refresh(assignment)
    return _build_assignment_out(
        assignment,
        {course.id: course},
        {current_user.id: current_user},
        None,
        datetime.now(timezone.utc),
    )


@router.put("/api/assignments/{assignment_id}", response_model=AssignmentOut)
def update_assignment(
    assignment_id: str,
    payload: AssignmentUpdateRequest,
    current_user: User = Depends(require_role(UserRole.faculty)),
    db: Session = Depends(get_db),
) -> AssignmentOut:
    assignment = db.get(Assignment, assignment_id)
    if assignment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Assignment not found")
    if assignment.faculty_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to modify this assignment")

    updates = payload.model_dump(exclude_unset=True)
    deadline_changed = "deadline" in updates and updates["deadline"] != assignment.deadline
    for field, value in updates.items():
        if value is not None:
            setattr(assignment, field, value)

    if deadline_changed:
        sections = set(
            db.scalars(
                select(TimetableEntry.section).where(TimetableEntry.course_id == assignment.course_id)
            ).all()
        )
        student_ids: list[str] = []
        for sec in sections:
            student_ids.extend(s.id for s in get_section_students(db, sec))
        course = db.get(Course, assignment.course_id)
        if student_ids:
            notify_users(
                db,
                student_ids,
                notif_type="assignment_updated",
                title=f"Deadline Updated: {course.code if course else assignment.course_id}",
                body=f"Assignment '{assignment.title}' deadline updated to {assignment.deadline.isoformat()}.",
                related_id=assignment.id,
            )

    db.commit()
    db.refresh(assignment)
    course = db.get(Course, assignment.course_id)
    courses = {course.id: course} if course else {}
    return _build_assignment_out(
        assignment,
        courses,
        {current_user.id: current_user},
        None,
        datetime.now(timezone.utc),
    )


@router.post("/api/assignments/{assignment_id}/completion", response_model=AssignmentOut)
def set_assignment_completion(
    assignment_id: str,
    payload: AssignmentCompletionRequest,
    current_user: User = Depends(require_role(UserRole.student)),
    db: Session = Depends(get_db),
) -> AssignmentOut:
    assignment = db.get(Assignment, assignment_id)
    if assignment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Assignment not found")

    sec = resolve_student_section(current_user)
    sec_course_ids = (
        set(
            db.scalars(
                select(TimetableEntry.course_id).where(TimetableEntry.section == sec)
            ).all()
        )
        if sec
        else set()
    )
    if assignment.course_id not in sec_course_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not authorized to access this assignment",
        )

    existing = db.scalar(
        select(AssignmentCompletion).where(
            AssignmentCompletion.assignment_id == assignment_id,
            AssignmentCompletion.student_id == current_user.id,
        )
    )
    if payload.completed:
        if existing is None:
            existing = AssignmentCompletion(
                assignment_id=assignment_id,
                student_id=current_user.id,
                completed_at=datetime.now(timezone.utc),
            )
            db.add(existing)
            db.commit()
            db.refresh(existing)
    else:
        if existing is not None:
            db.delete(existing)
            db.commit()
            existing = None

    course = db.get(Course, assignment.course_id)
    faculty = db.get(User, assignment.faculty_id)
    return _build_assignment_out(
        assignment,
        {course.id: course} if course else {},
        {faculty.id: faculty} if faculty else {},
        existing,
        datetime.now(timezone.utc),
    )


@router.delete("/api/assignments/{assignment_id}")
def delete_assignment(assignment_id: str, current_user: User = Depends(require_role(UserRole.faculty, UserRole.admin)), db: Session = Depends(get_db)):
    a = db.get(Assignment, assignment_id)
    if a is None:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if current_user.role == UserRole.faculty and a.faculty_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to delete this assignment")
    db.query(AssignmentCompletion).filter(AssignmentCompletion.assignment_id == assignment_id).delete()
    db.delete(a)
    db.add(AuditLog(user_id=current_user.id, action="assignment_deleted", detail=f"assignment={assignment_id}"))
    db.commit()
    return {"status": "deleted", "id": assignment_id}


@router.get("/api/faculty/classes")
def faculty_classes(current_user: User = Depends(require_role(UserRole.faculty)), db: Session = Depends(get_db)):
    entries = db.scalars(select(TimetableEntry).where(TimetableEntry.faculty_id == current_user.id)).all()
    courses = {c.id: c for c in db.scalars(select(Course)).all()}
    seen = {}
    for e in entries:
        key = (e.section, e.course_id)
        if key not in seen:
            c = courses.get(e.course_id)
            seen[key] = {"section": e.section, "course_id": e.course_id,
                         "course_code": c.code if c else e.course_id,
                         "course_name": c.name if c else e.course_id,
                         "student_count": len(get_section_students(db, e.section))}
    return sorted(seen.values(), key=lambda x: (x["section"], x["course_code"]))


@router.get("/api/events", response_model=list[CampusEventOut])
def list_events(kind: str | None = Query(default=None), current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    stmt = select(CampusEvent).order_by(CampusEvent.event_date.asc())
    if kind:
        stmt = stmt.where(CampusEvent.kind == kind)
    return [e for e in db.scalars(stmt).all()
            if current_user.role in (UserRole.management, UserRole.admin) or is_user_targeted(current_user, e.target)]


@router.post("/api/events", response_model=CampusEventOut, status_code=201)
@limiter.limit(write_limit)
def create_event(request: Request, payload: CampusEventCreate, current_user: User = Depends(require_role(UserRole.management, UserRole.admin)), db: Session = Depends(get_db)):
    ev = CampusEvent(**payload.model_dump(), created_by=current_user.id)
    db.add(ev); db.flush()
    targeted = [u for u in get_targeted_users(db, payload.target) if u.id != current_user.id]
    notify_users(db, [u.id for u in targeted], notif_type=payload.kind,
                 title=f"{'Holiday' if payload.kind=='holiday' else 'Event'}: {payload.title}",
                 body=f"{payload.event_date.isoformat()} {payload.venue} {payload.description}".strip(),
                 related_id=ev.id)
    db.add(AuditLog(user_id=current_user.id, action=f"{payload.kind}_published", detail=f"event={ev.id} date={payload.event_date}"))
    db.commit(); db.refresh(ev)
    return ev


@router.delete("/api/events/{event_id}")
def delete_event(event_id: str, current_user: User = Depends(require_role(UserRole.management, UserRole.admin)), db: Session = Depends(get_db)):
    ev = db.get(CampusEvent, event_id)
    if ev is None:
        raise HTTPException(status_code=404, detail="Event not found")
    db.delete(ev)
    db.add(AuditLog(user_id=current_user.id, action="event_deleted", detail=f"event={event_id}"))
    db.commit()
    return {"status": "deleted", "id": event_id}


def _test_out(db, t):
    c = db.get(Course, t.course_id); f = db.get(User, t.faculty_id)
    out = ScheduledTestOut.model_validate(t)
    out.course_code = c.code if c else t.course_id
    out.course_name = c.name if c else t.course_id
    out.faculty_name = f.name if f else "Faculty"
    return out


@router.get("/api/tests", response_model=list[ScheduledTestOut])
def list_tests(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    items = db.scalars(select(ScheduledTest).order_by(ScheduledTest.test_date.asc())).all()
    if current_user.role == UserRole.student:
        sec = resolve_student_section(current_user)
        items = [t for t in items if t.section == sec]
    elif current_user.role == UserRole.faculty:
        items = [t for t in items if t.faculty_id == current_user.id]
    return [_test_out(db, t) for t in items]


@router.post("/api/tests", response_model=ScheduledTestOut, status_code=201)
@limiter.limit(write_limit)
def create_test(request: Request, payload: ScheduledTestCreate, current_user: User = Depends(require_role(UserRole.faculty)), db: Session = Depends(get_db)):
    course = db.get(Course, payload.course_id)
    if course is None:
        raise HTTPException(status_code=404, detail="Course not found")
    if db.scalar(select(TimetableEntry.id).where(TimetableEntry.faculty_id == current_user.id,
                 TimetableEntry.course_id == payload.course_id, TimetableEntry.section == payload.section)) is None:
        raise HTTPException(status_code=403, detail="You are not assigned to teach this course to this section")
    t = ScheduledTest(**payload.model_dump(), faculty_id=current_user.id)
    db.add(t); db.flush()
    notify_users(db, [s.id for s in get_section_students(db, payload.section)],
                 notif_type="test_scheduled", title=f"Test Scheduled: {course.code}",
                 body=f"{payload.title} on {payload.test_date.isoformat()} at {payload.start_time}",
                 related_id=t.id)
    db.add(AuditLog(user_id=current_user.id, action="test_scheduled", detail=f"test={t.id} course={payload.course_id} section={payload.section}"))
    db.commit(); db.refresh(t)
    return _test_out(db, t)


@router.delete("/api/tests/{test_id}")
def delete_test(test_id: str, current_user: User = Depends(require_role(UserRole.faculty, UserRole.admin)), db: Session = Depends(get_db)):
    t = db.get(ScheduledTest, test_id)
    if t is None:
        raise HTTPException(status_code=404, detail="Test not found")
    if current_user.role == UserRole.faculty and t.faculty_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized")
    db.delete(t); db.commit()
    return {"status": "deleted", "id": test_id}
