from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.user import User, UserRole

DEMO_USERS = [
    ("Aarav Sharma", "student@campus360.edu", "Student@123", UserRole.student, "CSE", "A"),
    ("Priya Nair", "student2@campus360.edu", "Student@123", UserRole.student, "ECE", "B"),
    ("Rohan Verma", "student3@campus360.edu", "Student@123", UserRole.student, "CSE", "A"),
    ("Dr. Kavita Rao", "faculty@campus360.edu", "Faculty@123", UserRole.faculty, "CSE", None),
    ("Prof. Suresh Babu", "faculty2@campus360.edu", "Faculty@123", UserRole.faculty, "ECE", None),
    ("Meera Iyer", "management@campus360.edu", "Management@123", UserRole.management, "Administration", None),
    ("Vikram Reddy", "admin@campus360.edu", "Admin@123", UserRole.admin, "IT", None),
]


DEMO_USER_META = {
    "student@campus360.edu": ("23CSE3A01", 3),
    "student2@campus360.edu": ("24ECE2B01", 2),
    "student3@campus360.edu": ("23CSE3A02", 3),
}


def seed_demo_users(db: Session) -> None:
    """Idempotently seed synthetic demo users and backfill roll_number/year metadata."""
    existing_users = {u.email: u for u in db.scalars(select(User)).all()}
    changed = False
    for name, email, raw_pw, role, dept, section in DEMO_USERS:
        roll_no, year = DEMO_USER_META.get(email, (None, None))
        if email in existing_users:
            u = existing_users[email]
            if roll_no and not u.roll_number:
                u.roll_number = roll_no
                changed = True
            if year and not u.year:
                u.year = year
                changed = True
            continue
        db.add(
            User(
                name=name,
                email=email,
                password_hash=hash_password(raw_pw),
                role=role,
                department=dept,
                section=section,
                roll_number=roll_no,
                year=year,
                is_active=True,
            )
        )
        changed = True
    if changed:
        db.commit()
