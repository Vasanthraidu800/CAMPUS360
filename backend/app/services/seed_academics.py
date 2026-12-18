from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.academics import (
    Assignment,
    AttendanceRecord,
    CampusEvent,
    ScheduledTest,
    Course,
    Notice,
    NoticePriority,
    TimetableEntry,
    TimetableStatus,
)
from app.models.campus import Document, DocumentStatus
from app.models.user import User, UserRole
from app.services.storage import ensure_seed_document_file, resolve_stored_file

COURSES = [
    ("cs301", "CS301", "Data Structures & Algorithms", "CSE"),
    ("cs302", "CS302", "Database Management Systems", "CSE"),
    ("cs303", "CS303", "Operating Systems", "CSE"),
    ("cs304", "CS304", "Computer Networks", "CSE"),
    ("cs305", "CS305", "Software Engineering", "CSE"),
    ("cs306", "CS306", "Artificial Intelligence", "CSE"),
    ("ec201", "EC201", "Signals & Systems", "ECE"),
    ("ec202", "EC202", "Digital Electronics", "ECE"),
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
    "academic-room-101",
    "academic-room-204",
    "academic-room-302",
    "central-library-201",
    "it-helpdesk-202",
]

STUDY_MATERIALS = [
    (
        "cs301",
        "department:CSE",
        "CS301 Unit 3: Shortest Path Graphs Study Guide",
        "Lecture notes covering Dijkstra, Bellman-Ford, relaxation proofs, and time complexity trade-offs.",
        "cs301_shortest_paths",
        "# CS301: Shortest Path Algorithms\n\n## Dijkstra's Algorithm\n- Works on non-negative edge weights.\n- Time complexity with binary heap: O((V + E) log V).\n\n## Bellman-Ford Algorithm\n- Handles negative edge weights and detects negative cycles.\n- Time complexity: O(V * E).\n\n## Practice Checklist\n1. Trace Dijkstra on a 6-node directed graph.\n2. Identify when Bellman-Ford finishes early.\n",
    ),
    (
        "cs302",
        "department:CSE",
        "CS302 Unit 2: Relational Normalization Notes",
        "Step-by-step reference covering 1NF, 2NF, 3NF, BCNF, and lossless decomposition.",
        "cs302_normalization",
        "# CS302: Relational Normalization\n\n## Normal Forms\n- 1NF: Atomic attribute values.\n- 2NF: No partial dependency on candidate keys.\n- 3NF: No transitive dependency for non-prime attributes.\n- BCNF: For every non-trivial functional dependency X -> Y, X is a superkey.\n\n## Decomposition Checks\n- Lossless join property.\n- Dependency preservation.\n",
    ),
    (
        "cs303",
        "department:CSE",
        "CS303 Lab Manual: CPU Scheduling Reference",
        "Comparison sheet for FCFS, SJF, SRTF, Priority, and Round-Robin scheduling.",
        "cs303_cpu_scheduling",
        "# CS303: CPU Scheduling\n\n## Metrics\n- Turnaround Time = Completion Time - Arrival Time\n- Waiting Time = Turnaround Time - Burst Time\n\n## Round-Robin Tip\nChoose time quantum larger than context-switch overhead to reduce thrashing while maintaining responsiveness.\n",
    ),
    (
        "cs304",
        "department:CSE",
        "CS304 Reference: TCP/IP & Subnetting Cheat Sheet",
        "Summary of OSI/TCP-IP layers, CIDR notation, and three-way handshake states.",
        "cs304_networking",
        "# CS304: Computer Networks\n\n## TCP Three-Way Handshake\n1. Client sends SYN\n2. Server responds SYN-ACK\n3. Client replies ACK\n\n## CIDR Masks\n- /24 = 256 addresses (254 usable)\n- /26 = 64 addresses (62 usable)\n- /28 = 16 addresses (14 usable)\n",
    ),
    (
        "cs305",
        "department:CSE",
        "CS305 Guide: Requirements & Agile Testing",
        "Concise guide on user stories, acceptance criteria, unit vs integration tests, and CI.",
        "cs305_software_eng",
        "# CS305: Software Engineering\n\n## Verification Pyramid\n- Unit tests: fast, isolated logic verification.\n- Integration tests: API, DB, and auth boundaries.\n- End-to-end tests: critical user journeys.\n",
    ),
    (
        "cs306",
        "department:CSE",
        "CS306 Notes: Heuristic Search & A* Fundamentals",
        "Overview of BFS, DFS, Greedy Best-First Search, admissibility, and consistency in A*.",
        "cs306_heuristic_search",
        "# CS306: Artificial Intelligence\n\n## A* Evaluation\n- f(n) = g(n) + h(n)\n- Admissible heuristic never overestimates remaining cost to goal.\n- Consistent heuristic satisfies triangle inequality h(n) <= c(n, n') + h(n').\n",
    ),
    (
        "ec201",
        "department:ECE",
        "EC201 Notes: Fourier Transform Properties",
        "Reference table of linearity, time-shift, frequency-shift, and convolution properties.",
        "ec201_fourier",
        "# EC201: Signals & Systems\n\n## Key Properties\n- Linearity: a*x(t) + b*y(t) <-> a*X(w) + b*Y(w)\n- Time Shift: x(t - t0) <-> exp(-j*w*t0) * X(w)\n- Convolution in time corresponds to multiplication in frequency.\n",
    ),
    (
        "ec202",
        "department:ECE",
        "EC202 Lab Guide: Karnaugh Map Simplification",
        "Worked rules for 3-variable and 4-variable SOP minimization and don't-care conditions.",
        "ec202_kmap",
        "# EC202: Digital Electronics\n\n## K-Map Rules\n- Group adjacent 1s in powers of 2 (1, 2, 4, 8, 16).\n- Wrap around edges are adjacent.\n- Use don't-care (X) entries only when they enlarge groups.\n",
    ),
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
    existing_users = {u.email: u for u in db.scalars(select(User)).all()}
    pw_hash = hash_password("Student@123")
    for idx in range(3, 61):
        email = f"cse3a.{idx:02d}@campus360.edu"
        roll_no = f"23CSE3A{idx:02d}"
        if email not in existing_users:
            db.add(
                User(
                    name=f"CSE-3A Student {idx:02d}",
                    email=email,
                    password_hash=pw_hash,
                    role=UserRole.student,
                    department="CSE",
                    section="CSE-3A",
                    roll_number=roll_no,
                    year=3,
                    is_active=True,
                )
            )
        else:
            u = existing_users[email]
            if not u.roll_number:
                u.roll_number = roll_no
            if not u.year:
                u.year = 3
    db.flush()

    faculty = db.scalar(select(User).where(User.email == "faculty@campus360.edu"))
    faculty2 = db.scalar(select(User).where(User.email == "faculty2@campus360.edu"))
    student1 = db.scalar(select(User).where(User.email == "student@campus360.edu"))
    mgmt = db.scalar(select(User).where(User.email == "management@campus360.edu"))

    if not faculty or not student1:
        db.commit()
        return

    # 3. Timetable for CSE-3A (Mon-Sat, 5 entries/day = 30 entries)
    cse_course_ids = [c[0] for c in COURSES if c[3] == "CSE"]
    cse_tt_count = db.scalar(
        select(func.count()).select_from(TimetableEntry).where(TimetableEntry.section == "CSE-3A")
    ) or 0
    if cse_tt_count == 0:
        for d_idx, day in enumerate(DAYS):
            for s_idx, (start_t, end_t) in enumerate(SLOTS):
                cid = cse_course_ids[(d_idx + s_idx) % len(cse_course_ids)]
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

    # Upgrade legacy corridor room slugs on seeded CSE-3A entries to real classroom nodes
    legacy_map = {
        "academic-corridor-f1": "academic-room-101",
        "academic-corridor-f2": "academic-room-204",
        "academic-corridor-f3": "academic-room-302",
    }
    legacy_entries = db.scalars(
        select(TimetableEntry).where(TimetableEntry.room_node_id.in_(list(legacy_map.keys())))
    ).all()
    for ent in legacy_entries:
        ent.room_node_id = legacy_map[ent.room_node_id]

    # Small timetable for ECE-2B so cross-department isolation is verifiable
    ece_tt_count = db.scalar(
        select(func.count()).select_from(TimetableEntry).where(TimetableEntry.section == "ECE-2B")
    ) or 0
    if ece_tt_count == 0 and faculty2 is not None:
        ece_slots = [
            ("Mon", "09:00", "09:50", "ec201", "academic-room-102"),
            ("Tue", "10:00", "10:50", "ec202", "academic-room-102"),
            ("Wed", "11:00", "11:50", "ec201", "academic-room-102"),
            ("Thu", "13:00", "13:50", "ec202", "academic-room-102"),
            ("Fri", "09:00", "09:50", "ec201", "academic-room-102"),
        ]
        for day, start_t, end_t, cid, room in ece_slots:
            db.add(
                TimetableEntry(
                    section="ECE-2B",
                    course_id=cid,
                    faculty_id=faculty2.id,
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

    # 7. Course-linked Study Materials with real downloadable .md files stored on disk
    existing_docs = {d.title: d for d in db.scalars(select(Document)).all()}
    creator = faculty or mgmt
    if creator is not None:
        for cid, target, title, desc, slug, md_body in STUDY_MATERIALS:
            stored_name, orig_name, content_type = ensure_seed_document_file(slug, ".md", md_body)
            if title not in existing_docs:
                db.add(
                    Document(
                        title=title,
                        category="Study Material",
                        source=f"{cid.upper()} Course Faculty",
                        doc_date=date(2026, 12, 18),
                        office_id="central-library-201",
                        course_id=cid,
                        description=desc,
                        target=target,
                        original_filename=orig_name,
                        content_type=content_type,
                        file_path=stored_name,
                        content_text=md_body,
                        status=DocumentStatus.approved,
                        created_by=creator.id,
                    )
                )
            else:
                doc = existing_docs[title]
                if not doc.file_path or resolve_stored_file(doc.file_path) is None:
                    doc.file_path = stored_name
                    doc.original_filename = orig_name
                    doc.content_type = content_type

    # 8. Events / holidays / scheduled tests (synthetic demo data)
    if (db.scalar(select(func.count()).select_from(CampusEvent)) or 0) == 0 and mgmt is not None:
        today = date.today()
        db.add_all([
            CampusEvent(kind="event", title="HackWithAditya 2026 Demo Day",
                        description="Final Campus360 demo and project showcase (synthetic demo event).",
                        event_date=today + timedelta(days=2), venue="Main Auditorium", target="all", created_by=mgmt.id),
            CampusEvent(kind="holiday", title="College Holiday - Festival Break",
                        description="No classes; offices closed (synthetic demo holiday).",
                        event_date=today + timedelta(days=9), venue="", target="all", created_by=mgmt.id),
        ])
    if (db.scalar(select(func.count()).select_from(ScheduledTest)) or 0) == 0:
        db.add(ScheduledTest(course_id="cs301", faculty_id=faculty.id, section="CSE-3A",
                             title="CS301 Unit Test - Graphs", description="Dijkstra, BFS/DFS and complexity.",
                             test_date=date.today() + timedelta(days=4), start_time="10:00",
                             room_node_id="academic-room-101"))

    db.commit()
