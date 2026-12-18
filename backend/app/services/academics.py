from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.academics import AttendanceRecord, Course, Notification, TimetableEntry
from app.models.user import User, UserRole


def resolve_student_section(user: User) -> str | None:
    """Normalize short section codes (e.g. 'A' with dept='CSE', year=3) to 'CSE-3A'."""
    if not user.section:
        return None
    sec = user.section.strip()
    if not sec:
        return None
    if "-" in sec:
        return sec
    if len(sec) == 1 and user.department:
        if user.year:
            return f"{user.department}-{user.year}{sec.upper()}"
        if sec == "A" and user.department == "CSE":
            return "CSE-3A"
    return sec


def get_section_students(db: Session, section: str) -> list[User]:
    students = db.scalars(
        select(User).where(User.role == UserRole.student, User.is_active.is_(True))
    ).all()
    return [s for s in students if resolve_student_section(s) == section]


def get_targeted_users(db: Session, target: str) -> list[User]:
    users = db.scalars(select(User).where(User.is_active.is_(True))).all()
    if target == "all":
        return list(users)
    if target.startswith("section:"):
        sec = target.split(":", 1)[1]
        return [u for u in users if resolve_student_section(u) == sec]
    if target.startswith("department:"):
        dept = target.split(":", 1)[1]
        return [u for u in users if u.department == dept]
    if target.startswith("role:"):
        role = target.split(":", 1)[1]
        return [u for u in users if u.role.value == role]
    return []


def is_user_targeted(user: User, target: str) -> bool:
    if target == "all":
        return True
    if target.startswith("section:"):
        return resolve_student_section(user) == target.split(":", 1)[1]
    if target.startswith("department:"):
        return user.department == target.split(":", 1)[1]
    if target.startswith("role:"):
        return user.role.value == target.split(":", 1)[1]
    return False


def compute_classes_needed(attended: int, total: int, threshold: int = 75) -> int:
    """Exact integer math: smallest x >= 0 such that (attended + x)/(total + x) >= threshold/100."""
    if total == 0:
        return 0
    if attended * 100 >= threshold * total:
        return 0
    den = 100 - threshold
    if den <= 0:
        return 0
    num = threshold * total - 100 * attended
    return max(0, (num + den - 1) // den)


def compute_safe_to_skip_for_threshold(attended: int, total: int, threshold: int = 75) -> int:
    """Exact integer math: largest y >= 0 such that attended/(total + y) >= threshold/100."""
    if total == 0 or attended * 100 < threshold * total:
        return 0
    if threshold <= 0:
        return 0
    return max(0, (100 * attended - threshold * total) // threshold)


def compute_classes_needed_to_75(attended: int, total: int) -> int:
    return compute_classes_needed(attended, total, threshold=75)


def compute_safe_to_skip(attended: int, total: int) -> int:
    return compute_safe_to_skip_for_threshold(attended, total, threshold=75)


def is_below_threshold(attended: int, total: int, threshold: int = 75) -> bool:
    return total > 0 and attended * 100 < threshold * total


def classify_assignment_deadline(
    deadline: datetime,
    is_completed: bool = False,
    now: datetime | None = None,
) -> str:
    if is_completed:
        return "completed"
    ref = now or datetime.now(timezone.utc)
    if ref.tzinfo is None:
        ref = ref.replace(tzinfo=timezone.utc)
    dl = deadline if deadline.tzinfo is not None else deadline.replace(tzinfo=timezone.utc)
    if dl.timestamp() < ref.timestamp():
        return "overdue"
    dl_date = dl.astimezone(timezone.utc).date()
    ref_date = ref.astimezone(timezone.utc).date()
    day_diff = (dl_date - ref_date).days
    if day_diff == 0:
        return "due_today"
    if day_diff == 1:
        return "due_tomorrow"
    return "upcoming"


def build_student_attendance(db: Session, student_id: str) -> dict:
    student = db.get(User, student_id)
    records = db.scalars(
        select(AttendanceRecord).where(AttendanceRecord.student_id == student_id)
    ).all()
    courses = {c.id: c for c in db.scalars(select(Course)).all()}

    by_course: dict[str, list[bool]] = {}
    for rec in records:
        by_course.setdefault(rec.course_id, []).append(rec.present)

    # Include every course from the student's section timetable even if 0 classes are marked yet
    if student is not None:
        sec = resolve_student_section(student)
        if sec:
            sec_course_ids = db.scalars(
                select(TimetableEntry.course_id).where(TimetableEntry.section == sec)
            ).all()
            for cid in sec_course_ids:
                by_course.setdefault(cid, [])

    subjects = []
    total_attended = 0
    total_classes = 0
    alerts = []

    for cid in sorted(by_course.keys()):
        vals = by_course[cid]
        att = sum(1 for v in vals if v)
        tot = len(vals)
        total_attended += att
        total_classes += tot
        pct = round((att / tot) * 100.0, 2) if tot > 0 else 0.0
        needed = compute_classes_needed_to_75(att, tot)
        skip = compute_safe_to_skip(att, tot)
        course = courses.get(cid)
        cname = course.name if course else cid
        ccode = course.code if course else cid
        subjects.append(
            {
                "course_id": cid,
                "course_code": ccode,
                "course_name": cname,
                "attended": att,
                "total": tot,
                "percent": pct,
                "classes_needed_to_75": needed,
                "safe_to_skip": skip,
            }
        )
        # Exact integer comparison (avoids rounding 74.995% up to 75.0%)
        if is_below_threshold(att, tot, 75):
            alerts.append(
                f"{ccode} ({cname}) is at {pct}% — attend {needed} more class(es) to reach 75%."
            )

    overall = round((total_attended / total_classes) * 100.0, 2) if total_classes > 0 else 0.0
    overall_needed = compute_classes_needed_to_75(total_attended, total_classes)
    overall_skip = compute_safe_to_skip(total_attended, total_classes)
    overall_low = is_below_threshold(total_attended, total_classes, 75)
    if overall_low and not alerts:
        alerts.append(
            f"Overall attendance is at {overall}% — attend {overall_needed} more class(es) to reach 75%."
        )

    return {
        "overall_percent": overall,
        "total_attended": total_attended,
        "total_classes": total_classes,
        "overall_classes_needed_to_75": overall_needed,
        "overall_safe_to_skip": overall_skip,
        "overall_low_attendance": overall_low,
        "subjects": subjects,
        "low_attendance_alert": len(alerts) > 0 or overall_low,
        "alerts": alerts,
    }


def notify_users(
    db: Session,
    user_ids: list[str],
    notif_type: str,
    title: str,
    body: str,
    related_id: str | None = None,
    deduplicate_unread: bool = False,
) -> int:
    if not user_ids:
        return 0
    target_ids = list(dict.fromkeys(user_ids))
    if deduplicate_unread and related_id is not None:
        existing_unread = set(
            db.scalars(
                select(Notification.user_id).where(
                    Notification.user_id.in_(target_ids),
                    Notification.type == notif_type,
                    Notification.related_id == related_id,
                    Notification.is_read.is_(False),
                )
            ).all()
        )
        target_ids = [uid for uid in target_ids if uid not in existing_unread]

    notifs = [
        Notification(
            user_id=uid,
            type=notif_type,
            title=title,
            body=body,
            related_id=related_id,
            is_read=False,
        )
        for uid in target_ids
    ]
    if notifs:
        db.add_all(notifs)
    return len(notifs)
