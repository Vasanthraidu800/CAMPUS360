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


def seed_demo_users(db: Session) -> None:
    """Idempotently seed synthetic demo users."""
    existing_emails = set(db.scalars(select(User.email)).all())
    added = False
    for name, email, raw_pw, role, dept, section in DEMO_USERS:
        if email in existing_emails:
            continue
        db.add(
            User(
                name=name,
                email=email,
                password_hash=hash_password(raw_pw),
                role=role,
                department=dept,
                section=section,
                is_active=True,
            )
        )
        added = True
    if added:
        db.commit()
