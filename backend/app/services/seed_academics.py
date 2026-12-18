from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.academics import (
    Assignment,
    AttendanceRecord,
    Course,
    Notice,
    NoticePriority,
    TimetableEntry,
    TimetableStatus,
)
from app.models.user import User, UserRole

COURSES = [
    ("cs301", "CS301", "Data Structures & Algorithms", "CSE"),
    ("cs302", "CS302", "Database Management Systems", "CSE"),
    ("cs303", "CS303", "Operating Systems", "CSE"),
    ("cs304", "CS304", "Computer Networks", "CSE"),
    ("cs305", "CS305", "Software Engineering", "CSE"),
    ("cs306", "CS306", "Artificial Intelligence", "CSE"),
]

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
SLOTS = [
    ("09:00", "09:50"),
    ("10:00", "10:50"),
    ("11:00", "11:50"),
    ("13:00", "13:50"),
    ("14:00", "14:50"),
]
ROOM_NODES = [
    "academic-corridor-f2",
    "academic-corridor-f3",
    "central-library-201",
    "it-helpdesk-202",
    "academic-corridor-f1",
]


def seed_academics_data(db: Session) -> None:
    """Idempotently seed courses, 60-student CSE-3A roster, timetable, attendance, notices, and assignments."""
    # 1. Courses
    existing_courses = set(db.scalars(select(Course.id)).all())
    for cid, code, name, dept in COURSES:
        if cid not in existing_courses:
            db.add(Course(id=cid, code=code, name=name, department=dept))
    db.flush()

    # 2. 60-student roster for CSE-3A (student@campus360.edu + student3@campus360.edu + 58 synthetic)
    existing_emails = set(db.scalars(select(User.email)).all())
    pw_hash = hash_password("Student@123")
    for idx in range(3, 61):
        email = f"cse3a.{idx:02d}@campus360.edu"
        if email not in existing_emails:
            db.add(
                User(
                    name=f"CSE-3A Student {idx:02d}",
                    email=email,
                    password_hash=pw_hash,
                    role=UserRole.student,
                    department="CSE",
                    section="CSE-3A",
                    is_active=True,
                )
            )
    db.flush()

    faculty = db.scalar(select(User).where(User.email == "faculty@campus360.edu"))
    faculty2 = db.scalar(select(User).where(User.email == "faculty2@campus360.edu"))
    student1 = db.scalar(select(User).where(User.email == "student@campus360.edu"))
    mgmt = db.scalar(select(User).where(User.email == "management@campus360.edu"))

    if not faculty or not student1:
        db.commit()
        return

    # 3. Timetable (Mon-Sat, 5 entries/day = 30 entries)
    tt_count = db.scalar(select(func.count()).select_from(TimetableEntry)) or 0
    if tt_count == 0:
        course_ids = [c[0] for c in COURSES]
        for d_idx, day in enumerate(DAYS):
            for s_idx, (start_t, end_t) in enumerate(SLOTS):
                cid = course_ids[(d_idx + s_idx) % len(course_ids)]
                fac_id = faculty.id if (s_idx % 3 != 2 or not faculty2) else faculty2.id
                room = ROOM_NODES[(d_idx + s_idx) % len(ROOM_NODES)]
                db.add(
                    TimetableEntry(
                        section="CSE-3A",
                        course_id=cid,
                        faculty_id=fac_id,
                        day_of_week=day,
                        start_time=start_t,
                        end_time=end_t,
                        room_node_id=room,
                        status=TimetableStatus.scheduled,
                    )
                )

    # 4. Attendance history for demo student1
    att_count = db.scalar(
        select(func.count())
        .select_from(AttendanceRecord)
        .where(AttendanceRecord.student_id == student1.id)
    ) or 0
    if att_count == 0:
        # (course_id, attended, total)
        spread = [
            ("cs301", 24, 34),  # 70.59% -> needs 6 classes to reach 75%
            ("cs302", 28, 32),  # 87.50%
            ("cs303", 26, 30),  # 86.67%
            ("cs304", 25, 30),  # 83.33%
            ("cs305", 27, 32),  # 84.38%
            ("cs306", 24, 28),  # 85.71%
        ]
        base_date = date(2026, 9, 1)
        records = []
        for cid, attended, total in spread:
            for i in range(total):
                records.append(
                    AttendanceRecord(
                        student_id=student1.id,
                        course_id=cid,
                        date=base_date + timedelta(days=i),
                        present=(i < attended),
                        marked_by=faculty.id,
                    )
                )
        db.add_all(records)

    # 5. Notices (5 notices incl. 1 emergency)
    notice_count = db.scalar(select(func.count()).select_from(Notice)) or 0
    if notice_count == 0:
        author = mgmt or faculty
        notices = [
            Notice(
                title="Emergency: Campus Water Supply Maintenance",
                body="Water supply in Academic Block will be suspended today from 14:00 to 17:00 for urgent pipeline repair.",
                category="Safety",
                priority=NoticePriority.emergency,
                author_id=author.id,
                author_role=author.role.value,
                target="all",
            ),
            Notice(
                title="Mid-Semester Exam Timetable Released",
                body="The mid-semester examination schedule for CSE-3A is now available on the portal.",
                category="Examinations",
                priority=NoticePriority.normal,
                author_id=author.id,
                author_role=author.role.value,
                target="section:CSE-3A",
            ),
            Notice(
                title="CSE Department Hackathon Registration",
                body="Teams of 3-4 students may register for the annual CSE Hackathon before Friday.",
                category="Events",
                priority=NoticePriority.normal,
                author_id=faculty.id,
                author_role=faculty.role.value,
                target="department:CSE",
            ),
            Notice(
                title="Library Extended Hours During Exams",
                body="Central Library will remain open until 22:00 on weekdays starting next Monday.",
                category="Library",
                priority=NoticePriority.normal,
                author_id=author.id,
                author_role=author.role.value,
                target="all",
            ),
            Notice(
                title="Scholarship Verification Deadline",
                body="Submit signed scholarship forms at Student Affairs Office (Room 106) by December 30.",
                category="Finance",
                priority=NoticePriority.normal,
                author_id=author.id,
                author_role=author.role.value,
                target="all",
            ),
        ]
        db.add_all(notices)

    # 6. Assignments (3 assignments with upcoming deadlines)
    assign_count = db.scalar(select(func.count()).select_from(Assignment)) or 0
    if assign_count == 0:
        now = datetime.now(timezone.utc)
        assignments = [
            Assignment(
                course_id="cs301",
                faculty_id=faculty.id,
                title="Graph Algorithms Implementation",
                description="Implement Dijkstra and Bellman-Ford in Python with complexity analysis.",
                deadline=now + timedelta(days=5),
            ),
            Assignment(
                course_id="cs302",
                faculty_id=faculty.id,
                title="ER Diagram & Normalization",
                description="Normalize the university schema to BCNF and submit SQL DDL.",
                deadline=now + timedelta(days=7),
            ),
            Assignment(
                course_id="cs303",
                faculty_id=faculty.id,
                title="CPU Scheduling Simulator",
                description="Simulate Round-Robin and SJF scheduling and compare average waiting time.",
                deadline=now + timedelta(days=10),
            ),
        ]
        db.add_all(assignments)

    db.commit()
