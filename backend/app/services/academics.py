import math
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.academics import AttendanceRecord, Course, Notification
from app.models.user import User, UserRole


def resolve_student_section(user: User) -> str | None:
    """Map demo student section 'A' in CSE to 'CSE-3A' seamlessly."""
    if user.section == "A" and user.department == "CSE":
        return "CSE-3A"
    return user.section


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
    return list(users)


def is_user_targeted(user: User, target: str) -> bool:
    if target == "all":
        return True
    if target.startswith("section:"):
        return resolve_student_section(user) == target.split(":", 1)[1]
    if target.startswith("department:"):
        return user.department == target.split(":", 1)[1]
    return False


def compute_classes_needed_to_75(attended: int, total: int) -> int:
    if total == 0:
        return 0
    if attended * 4 >= 3 * total:
        return 0
    return max(0, math.ceil(3 * total - 4 * attended))


def compute_safe_to_skip(attended: int, total: int) -> int:
    if total == 0 or attended * 4 < 3 * total:
        return 0
    return max(0, math.floor((4 * attended - 3 * total) / 3))


def build_student_attendance(db: Session, student_id: str) -> dict:
    records = db.scalars(
        select(AttendanceRecord).where(AttendanceRecord.student_id == student_id)
    ).all()
    courses = {c.id: c for c in db.scalars(select(Course)).all()}

    by_course: dict[str, list[bool]] = {}
    for rec in records:
        by_course.setdefault(rec.course_id, []).append(rec.present)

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
        if tot > 0 and pct < 75.0:
            alerts.append(
                f"{ccode} ({cname}) is at {pct}% — attend {needed} more class(es) to reach 75%."
            )

    overall = round((total_attended / total_classes) * 100.0, 2) if total_classes > 0 else 0.0
    return {
        "overall_percent": overall,
        "subjects": subjects,
        "low_attendance_alert": len(alerts) > 0,
        "alerts": alerts,
    }


def notify_users(
    db: Session,
    user_ids: list[str],
    notif_type: str,
    title: str,
    body: str,
    related_id: str | None = None,
) -> int:
    notifs = [
        Notification(
            user_id=uid,
            type=notif_type,
            title=title,
            body=body,
            related_id=related_id,
            is_read=False,
        )
        for uid in user_ids
    ]
    if notifs:
        db.add_all(notifs)
    return len(notifs)
