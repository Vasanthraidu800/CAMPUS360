from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.campus import CampusLocation, Document, DocumentStatus, Office, Service
from app.models.user import User
from app.services.navigation import get_campus_graph
from app.services.storage import ensure_seed_document_file, resolve_stored_file

# Building/floor values match data/seed/campus_graph.json exactly
OFFICES = [
    ("admin-office-101", "Academic Office", "Admin Block", "F1", "101", "Mon-Fri 09:30-16:30", "Ramesh Kulkarni", "+91-40-2345-1001", "academic@campus360.edu"),
    ("exam-cell-102", "Examination Cell", "Admin Block", "F1", "102", "Mon-Sat 09:30-16:00", "Dr. Sunita Deshmukh", "+91-40-2345-1002", "exams@campus360.edu"),
    ("accounts-office-103", "Accounts & Fees Office", "Admin Block", "G1", "103", "Mon-Fri 09:30-15:30", "Venkatesh Rao", "+91-40-2345-1003", "accounts@campus360.edu"),
    ("central-library-201", "Central Library", "Academic Block", "F2", "201", "Mon-Sat 08:00-20:00", "Ananya Krishnan", "+91-40-2345-2001", "library@campus360.edu"),
    ("placement-cell-301", "Training & Placement Cell", "Academic Block", "F3", "301", "Mon-Fri 09:30-17:00", "Karthik Menon", "+91-40-2345-3001", "placements@campus360.edu"),
    ("hostel-office-104", "Hostel Office", "Admin Block", "G1", "104", "Mon-Sat 09:00-17:00", "Prakash Reddy", "+91-40-2345-1004", "hostel@campus360.edu"),
    ("transport-office-105", "Transport Office", "Admin Block", "G1", "105", "Mon-Sat 08:30-16:30", "Srinivasulu Naidu", "+91-40-2345-1005", "transport@campus360.edu"),
    ("student-affairs-106", "Student Affairs Office", "Admin Block", "F1", "106", "Mon-Fri 09:30-16:30", "Deepika Joshi", "+91-40-2345-1006", "studentaffairs@campus360.edu"),
    ("it-helpdesk-202", "IT Helpdesk", "Academic Block", "F2", "202", "Mon-Sat 09:00-18:00", "Arjun Nair", "+91-40-2345-2002", "ithelp@campus360.edu"),
    ("principal-office-100", "Principal's Office", "Admin Block", "F1", "100", "Mon-Fri 10:00-16:00", "Dr. Madhava Rao", "+91-40-2345-1000", "principal@campus360.edu"),
]

SERVICES = [
    ("bonafide-certificate", "Bonafide Certificate", "Official certificate confirming active enrollment for bank, passport, or scholarship use.", "Certificates", ["College ID Card", "Fee Receipt"], ["Collect form at Academic Office", "Submit with ID copy", "Verify details with clerk", "Collect signed certificate"], "INR 50", "2 working days", "admin-office-101"),
    ("transfer-certificate", "Transfer Certificate (TC)", "Leaving certificate issued upon graduation or withdrawal from the university.", "Certificates", ["No-Dues Form", "Original ID Card", "Library Clearance"], ["Obtain No-Dues from all departments", "Submit TC application at Academic Office", "Pay clearance dues if any", "Collect TC after verification"], "INR 200", "5 working days", "admin-office-101"),
    ("migration-certificate", "Migration Certificate", "Certificate required for admission to another university.", "Certificates", ["Transfer Certificate Copy", "Provisional Degree / Marks Memo", "ID Card"], ["Submit migration form at Academic Office", "Attach TC and marks memo copies", "Pay prescribed fee at Accounts", "Collect certificate"], "INR 300", "5 working days", "admin-office-101"),
    ("fee-receipt", "Duplicate Fee Receipt", "Re-issue of official tuition or hostel fee payment receipt.", "Finance", ["Transaction Reference / UTR", "Student ID Card"], ["Provide UTR number at Accounts Office", "Verify ledger entry", "Collect stamped duplicate receipt"], "INR 50", "1 working day", "accounts-office-103"),
    ("hall-ticket-correction", "Hall Ticket Correction", "Correction of name, photo, or subject code on semester examination hall ticket.", "Examinations", ["Downloaded Hall Ticket", "ID Card", "Supporting Proof"], ["Report discrepancy at Examination Cell", "Submit correction slip with proof", "Download updated hall ticket"], "Free", "1 working day", "exam-cell-102"),
    ("marks-memo-correction", "Marks Memo Correction", "Rectification of typographical or grade errors on semester marks memos.", "Examinations", ["Original Marks Memo", "Hall Ticket Copy", "HOD Endorsement"], ["Submit application at Examination Cell", "Attach original memo and HOD note", "Collect corrected memo"], "INR 100", "7 working days", "exam-cell-102"),
    ("scholarship-application", "Scholarship Application", "State/Central merit and means scholarship verification and forwarding.", "Finance", ["Income Certificate", "Caste/Merit Certificate", "Bonafide", "Bank Passbook"], ["Upload documents on state portal", "Submit printout at Student Affairs", "Track verification status"], "Free", "10 working days", "student-affairs-106"),
    ("bus-pass", "University Bus Pass", "Semester-wise campus bus pass issuance and route assignment.", "Transport", ["ID Card", "2 Passport Photos", "Fee Receipt"], ["Select route at Transport Office", "Pay semester transport fee", "Collect laminated bus pass"], "INR 6,500/sem", "2 working days", "transport-office-105"),
    ("hostel-allotment", "Hostel Room Allotment", "Allotment of hostel accommodation and mess registration for students.", "Hostel", ["Admission Letter", "Medical Fitness Certificate", "Parent Consent"], ["Apply at Hostel Office", "Pay hostel & mess advance", "Receive room key from warden"], "INR 35,000/sem", "3 working days", "hostel-office-104"),
    ("library-card", "Library Membership Card", "Issuance of barcode-enabled library borrowing card.", "Library", ["College ID Card", "1 Passport Photo"], ["Fill membership slip at Central Library", "Activate barcode account", "Collect library card"], "Free", "1 working day", "central-library-201"),
    ("id-card-replacement", "ID Card Replacement", "Re-issuance of lost or damaged student/faculty identity card.", "General", ["FIR / Lost Declaration", "Fee Receipt"], ["Submit lost declaration at IT Helpdesk", "Pay replacement fee at Accounts", "Collect new smart ID card"], "INR 250", "3 working days", "it-helpdesk-202"),
    ("leave-application", "Medical / Duty Leave", "Approval of medical or official duty leave for attendance condonation.", "Academics", ["Medical Certificate / Event Letter", "Parent/HOD Signature"], ["Submit leave form within 5 days of return", "Get HOD endorsement", "Submit to Academic Office"], "Free", "3 working days", "admin-office-101"),
    ("internship-permission", "Internship Permission Letter", "Official NOC and permission letter for industry internships.", "Placements", ["Offer Letter", "Attendance Record (>75%)"], ["Submit offer letter at Placement Cell", "Verify attendance eligibility", "Collect signed NOC"], "Free", "2 working days", "placement-cell-301"),
    ("transcript-request", "Official Transcripts", "Sealed official academic transcripts for higher studies or employment.", "Examinations", ["All Semester Marks Memos", "ID Card", "Fee Receipt"], ["Apply at Examination Cell", "Provide recipient address/count", "Collect sealed transcript envelopes"], "INR 500", "7 working days", "exam-cell-102"),
    ("duplicate-certificate", "Duplicate Degree / Memo", "Issuance of duplicate certificate in case of loss or damage.", "Examinations", ["Affidavit", "Newspaper Notice", "FIR Copy", "Fee Receipt"], ["Submit affidavit and FIR at Examination Cell", "Pay duplicate fee", "Collect after verification"], "INR 1,000", "15 working days", "exam-cell-102"),
]

DOCUMENTS = [
    ("Academic Calendar 2026-27 (Even Semester)", "Academics", "Academic Office", date(2026, 12, 1), "admin-office-101",
     "The Even Semester for Academic Year 2026-27 commences on January 4, 2027. Course registration and section allotment must be completed by January 8, 2027. Mid-semester examinations are scheduled from February 22 to February 27, 2027. Practicals and project viva-voce will be held from April 19 to April 24, 2027, followed by end-semester theory examinations starting May 3, 2027. Students are advised to maintain at least 75% attendance in every registered course. All academic schedule queries are handled by the Academic Office (Admin Block, F1, Room 101)."),
    ("End-Semester Examination Schedule Notice", "Examinations", "Examination Cell", date(2026, 12, 2), "exam-cell-102",
     "The Examination Cell hereby notifies the timetable for supplementary and regular end-semester examinations scheduled in December 2026. Morning sessions run from 09:30 AM to 12:30 PM, and afternoon sessions from 02:00 PM to 05:00 PM. Students must carry their printed hall ticket and valid university ID card to the examination hall. Electronic gadgets, smartwatches, and programmable calculators are strictly prohibited. Any discrepancy in subject codes or student details must be reported immediately to the Examination Cell (Admin Block, F1, Room 102)."),
    ("Semester Tuition Fee Deadline Circular", "Finance", "Accounts & Fees Office", date(2026, 12, 3), "accounts-office-103",
     "All undergraduate and postgraduate students are informed that the last date for payment of Even Semester tuition and laboratory fees without late fine is December 28, 2026. Payments can be made via the campus ERP portal using UPI, net banking, or demand draft drawn in favor of Campus360 University. A late fee of INR 100 per day applies from December 29, 2026, up to January 10, 2027. Students awaiting bank loan disbursements must submit a sanction letter at the Accounts & Fees Office (Admin Block, G1, Room 103)."),
    ("Bonafide Certificate Issuance Guidelines", "Certificates", "Academic Office", date(2026, 12, 4), "admin-office-101",
     "Students requiring a Bonafide Certificate for education loans, passport applications, visa processing, or external scholarships must apply at the Academic Office (Admin Block, F1, Room 101). Applicants must attach a photocopy of their valid university ID card and the latest semester fee receipt. Standard processing time is two working days. Urgent requests for visa interviews may be expedited upon presenting the appointment confirmation slip to the Section Officer."),
    ("Post-Matric & Merit Scholarship Notice", "Finance", "Student Affairs Office", date(2026, 12, 5), "student-affairs-106",
     "Applications for State Post-Matric Scholarships and University Merit-cum-Means Scholarships for 2026-27 are open until December 30, 2026. Eligible students must complete online registration on the state scholarship portal and submit the signed hardcopy along with income certificate, bonafide certificate, and bank passbook copy to the Student Affairs Office (Student Services Block, F1, Room 106). Incomplete applications will not be forwarded for verification."),
    ("Hostel Rules & Curfew Regulations", "Hostel", "Hostel Office", date(2026, 12, 6), "hostel-office-104",
     "All hostel residents must adhere to the campus curfew timing of 09:30 PM on weekdays and 10:00 PM on weekends. Overnight leave requires prior digital approval from the respective warden and parent confirmation. Unauthorized guests, cooking appliances, and loud music are prohibited inside hostel rooms. Mess rebates are granted only for continuous absences exceeding five days with prior intimation to the Hostel Office (Student Services Block, G1, Room 104)."),
    ("Central Library Borrowing & Conduct Rules", "Library", "Central Library", date(2026, 12, 7), "central-library-201",
     "Undergraduate students may borrow up to four books for 14 days, while postgraduate students and faculty may borrow up to eight books for 30 days. An overdue fine of INR 2 per day per book applies after the due date. Reference textbooks, journals, and question paper archives are strictly for in-library consultation. Silence must be maintained in reading halls. Library cards are issued at the Central Library (Knowledge Block, F2, Room 201)."),
    ("University Attendance Policy (75% Rule)", "Academics", "Academic Office", date(2026, 12, 8), "admin-office-101",
     "As per university academic regulations, a minimum of 75% attendance in each theory and laboratory course is mandatory to appear for end-semester examinations. Students with attendance between 65% and 74% may apply for medical condonation with valid hospitalization records and HOD endorsement. Attendance below 65% results in detention from the course examination. Attendance records are monitored weekly by the Academic Office (Admin Block, F1, Room 101)."),
    ("Campus Placement Drive Notice — Winter 2026", "Placements", "Training & Placement Cell", date(2026, 12, 9), "placement-cell-301",
     "The Training & Placement Cell announces the Winter 2026 campus recruitment drive for final-year B.Tech and M.Tech students. Participating companies include leading software, core engineering, and analytics firms. Eligible students with a CGPA of 6.5 or above and zero active backlogs must register on the placement portal by December 22, 2026. Pre-placement talks and aptitude assessments will be coordinated by the Placement Cell (Innovation Block, F3, Room 301)."),
    ("Official University Holiday List 2027", "General", "Principal's Office", date(2026, 12, 10), "principal-office-100",
     "The Principal's Office releases the official list of gazetted holidays for calendar year 2027, including Republic Day (Jan 26), Sankranti (Jan 14-15), Maha Shivaratri, Holi, Ugadi, Eid-ul-Fitr, Independence Day (Aug 15), Gandhi Jayanti (Oct 2), Dussehra, and Diwali. The university remains closed on second Saturdays. Any academic make-up classes will be notified separately by the Principal's Office (Admin Block, F1, Room 100)."),
    ("Campus Transport Routes & Bus Timings", "Transport", "Transport Office", date(2026, 12, 11), "transport-office-105",
     "University buses operate across 18 city routes covering Secunderabad, Kukatpally, LB Nagar, Madhapur, and Uppal. Morning buses depart starting points at 07:30 AM to reach campus by 08:50 AM. Evening return buses depart campus at 04:30 PM sharp. Students must display their semester bus pass while boarding. Route changes or pass renewals are processed at the Transport Office (Student Services Block, G1, Room 105)."),
    ("Student Code of Conduct & Discipline", "General", "Student Affairs Office", date(2026, 12, 12), "student-affairs-106",
     "Campus360 University expects all students to uphold academic integrity, mutual respect, and responsible use of campus facilities. Plagiarism, proxy attendance, damage to property, and possession of prohibited substances are punishable under disciplinary statutes. Students must wear their university ID card visibly on campus at all times. Disciplinary matters are reviewed by the Student Affairs Office (Student Services Block, F1, Room 106)."),
    ("Zero-Tolerance Anti-Ragging Policy", "Safety", "Student Affairs Office", date(2026, 12, 13), "student-affairs-106",
     "In accordance with UGC regulations, ragging in any form—physical, verbal, or digital—is strictly prohibited on campus, in hostels, and in university transport. Every student must submit an online anti-ragging undertaking at the start of the academic year. Violations attract immediate suspension, expulsion, and police reporting. Distress calls can be made 24/7 to the Anti-Ragging Helpline or the Student Affairs Office (Student Services Block, F1, Room 106)."),
    ("Student Grievance Redressal Procedure", "General", "Principal's Office", date(2026, 12, 14), "principal-office-100",
     "Students facing academic, administrative, or facility-related grievances may submit a written complaint to the Grievance Redressal Cell via the campus portal or physical drop-box. Grievances are acknowledged within 48 hours and resolved within 10 working days by the designated committee. Unresolved matters may be escalated to the Principal's Office (Admin Block, F1, Room 100)."),
    ("Examination Hall Rules & Malpractice Policy", "Examinations", "Examination Cell", date(2026, 12, 15), "exam-cell-102",
     "Candidates must occupy their allotted seats 15 minutes before the examination commences. No candidate is permitted to enter after 30 minutes from the start time. Possession of written chits, mobile phones, or unauthorized formula sheets constitutes malpractice and leads to cancellation of all registered papers for that semester. Malpractice cases are adjudicated by the Examination Cell (Admin Block, F1, Room 102)."),
    ("Answer Script Revaluation & Recounting Procedure", "Examinations", "Examination Cell", date(2026, 12, 16), "exam-cell-102",
     "Students dissatisfied with their end-semester theory marks may apply for recounting (INR 300/paper) or revaluation (INR 1,000/paper) within 7 days of result publication. Applications must be submitted online and the fee receipt deposited at the Examination Cell. Revised grades, if any, are updated within 15 working days by the Examination Cell (Admin Block, F1, Room 102)."),
    ("Undergraduate Internship & Credit Transfer Policy", "Placements", "Training & Placement Cell", date(2026, 12, 17), "placement-cell-301",
     "Final-year students may undertake a 16-week industry internship in lieu of elective coursework, subject to prior approval from their department HOD and the Training & Placement Cell. Students must maintain weekly progress logs and submit a final evaluation report from their industry mentor. NOCs are issued by the Placement Cell (Innovation Block, F3, Room 301)."),
    ("Annual Inter-Department Sports Day Notice", "Events", "Student Affairs Office", date(2026, 12, 18), "student-affairs-106",
     "The Annual Inter-Department Sports Meet will be held on January 22-23, 2027, at the University Athletics Ground. Events include athletics, cricket, football, badminton, and chess. Department captains must submit team rosters by January 10, 2027, to the Student Affairs Office (Student Services Block, F1, Room 106)."),
    ("AI & Cloud Computing Workshop Announcement", "Events", "IT Helpdesk", date(2026, 12, 18), "it-helpdesk-202",
     "A two-day hands-on workshop on Applied AI and Cloud Architecture will be conducted on January 16-17, 2027, in the Knowledge Block Auditorium. Participants will receive lab access and completion certificates. Wi-Fi credentials and lab software setup support are provided by the IT Helpdesk (Knowledge Block, F2, Room 202)."),
    ("Emergency Campus Closure & Weather Advisory", "Safety", "Principal's Office", date(2026, 12, 18), "principal-office-100",
     "In the event of severe weather alerts or civic emergencies, official campus closure notices are broadcast via SMS, email, and the Campus360 noticeboard by 06:30 AM. Scheduled examinations postponed due to emergency closures are rescheduled within one week. Official confirmation is issued solely by the Principal's Office (Admin Block, F1, Room 100)."),
]


def seed_campus_data(db: Session) -> None:
    """Idempotently seed offices, services, and downloadable circular documents."""
    for oid, name, building, floor, room, timings, cname, cphone, cemail in OFFICES:
        existing_office = db.get(Office, oid)
        if existing_office is None:
            db.add(
                Office(
                    id=oid,
                    name=name,
                    building=building,
                    floor=floor,
                    room=room,
                    timings=timings,
                    contact_name=cname,
                    contact_phone=cphone,
                    contact_email=cemail,
                )
            )
        else:
            # Keep building/floor synced with campus_graph.json
            existing_office.building = building
            existing_office.floor = floor
            existing_office.room = room
    db.flush()

    for sid, name, desc, cat, req_docs, steps, fee, ptime, oid in SERVICES:
        if db.get(Service, sid) is None:
            db.add(
                Service(
                    id=sid,
                    name=name,
                    description=desc,
                    category=cat,
                    required_documents=req_docs,
                    procedure_steps=steps,
                    fee=fee,
                    processing_time=ptime,
                    office_id=oid,
                )
            )
    db.flush()

    creator = db.scalar(select(User).limit(1))
    if creator is not None:
        existing_docs = {d.title: d for d in db.scalars(select(Document)).all()}
        for idx, (title, cat, source, ddate, oid, content) in enumerate(DOCUMENTS, start=1):
            slug = f"circular_{idx:02d}"
            file_body = f"{title}\nCategory: {cat}\nSource: {source}\nDate: {ddate.isoformat()}\n\n{content}\n"
            stored_name, orig_name, content_type = ensure_seed_document_file(slug, ".txt", file_body)
            if title not in existing_docs:
                db.add(
                    Document(
                        title=title,
                        category=cat,
                        source=source,
                        doc_date=ddate,
                        office_id=oid,
                        description=content[:180],
                        target="all",
                        original_filename=orig_name,
                        content_type=content_type,
                        file_path=stored_name,
                        content_text=content,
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
                if not doc.target:
                    doc.target = "all"
                if not doc.description:
                    doc.description = content[:180]

    db.commit()


# Outdoor campus landmarks with NO invented coordinates (must be configured by college management)
OUTDOOR_LANDMARK_SEEDS: list[dict[str, object]] = [
    {
        "id": "main-gate",
        "name": "Main Gate",
        "location_type": "gate",
        "description": "Primary college entrance for students, faculty, and visitors. Actual GPS coordinates required.",
        "entrance_info": "Main campus entry point; use Google Maps outdoor route from here to campus buildings.",
        "is_public": True,
        "is_entrance": True,
    },
    {
        "id": "admin-block",
        "name": "Admin Block",
        "location_type": "admin_block",
        "building_id": "admin-block",
        "building_name": "Admin Block",
        "floor_number": "G1",
        "description": "Administrative offices including Academic Office, Examination Cell, Accounts, Hostel, Transport, Student Affairs, and Principal's Office. Actual GPS coordinates required.",
        "entrance_info": "Enter via Admin Block Main Entrance (QR-ADMIN-ENTRANCE) or use the accessible ramp on the west side.",
        "entrance_node_id": "admin-entrance-g1",
        "indoor_node_id": "admin-entrance-g1",
        "is_public": True,
        "is_entrance": True,
    },
    {
        "id": "academic-block",
        "name": "Academic Block",
        "location_type": "academic_block",
        "building_id": "academic-block",
        "building_name": "Academic Block",
        "floor_number": "G1",
        "description": "Lecture halls, CSE Lab 302, Central Library, IT Helpdesk, and Training & Placement Cell. Actual GPS coordinates required.",
        "entrance_info": "Enter via Academic Block Main Entrance (QR-ACADEMIC-ENTRANCE) or use the accessible ramp; lift serves G1 to F3.",
        "entrance_node_id": "academic-entrance-g1",
        "indoor_node_id": "academic-entrance-g1",
        "is_public": True,
        "is_entrance": True,
    },
    {
        "id": "canteen",
        "name": "Campus Canteen",
        "location_type": "canteen",
        "description": "Student and staff dining facility. Actual GPS coordinates required.",
        "entrance_info": "Outdoor campus landmark awaiting real entrance details and GPS coordinates.",
        "is_public": True,
        "is_entrance": False,
    },
    {
        "id": "auditorium",
        "name": "Auditorium",
        "location_type": "auditorium",
        "description": "Main auditorium used for workshops, seminars, and campus events. Actual GPS coordinates required.",
        "entrance_info": "Outdoor campus landmark awaiting real entrance details and GPS coordinates.",
        "is_public": True,
        "is_entrance": False,
    },
    {
        "id": "parking",
        "name": "Campus Parking",
        "location_type": "parking",
        "description": "Designated visitor, student, and faculty parking area. Actual GPS coordinates required.",
        "entrance_info": "Outdoor campus landmark awaiting real entrance details and GPS coordinates.",
        "is_public": True,
        "is_entrance": False,
    },
    {
        "id": "hostel-block",
        "name": "Hostels",
        "location_type": "hostel",
        "description": "Residential hostel blocks (visit Hostel Office in Admin Block G1 Room 104 for allotments). Actual GPS coordinates required.",
        "entrance_info": "Outdoor campus landmark awaiting real entrance details and GPS coordinates.",
        "is_public": False,
        "is_entrance": False,
    },
    {
        "id": "sports-ground",
        "name": "University Athletics Ground",
        "location_type": "sports",
        "description": "Sports facilities for athletics, cricket, football, and inter-department meets. Actual GPS coordinates required.",
        "entrance_info": "Outdoor campus landmark awaiting real entrance details and GPS coordinates.",
        "is_public": True,
        "is_entrance": False,
    },
]

_BUILDING_ENTRANCE_MAP: dict[str, tuple[str, str, str]] = {
    "Admin Block": (
        "admin-block",
        "admin-entrance-g1",
        "Enter via Admin Block Main Entrance (QR-ADMIN-ENTRANCE) or accessible ramp.",
    ),
    "Academic Block": (
        "academic-block",
        "academic-entrance-g1",
        "Enter via Academic Block Main Entrance (QR-ACADEMIC-ENTRANCE) or accessible ramp.",
    ),
}

_PUBLIC_INDOOR_IDS: set[str] = {
    "admin-office-101",
    "exam-cell-102",
    "accounts-office-103",
    "central-library-201",
    "placement-cell-301",
    "student-affairs-106",
    "transport-office-105",
    "principal-office-100",
    "hostel-office-104",
    "it-helpdesk-202",
}


def _infer_location_type(node_id: str, node_name: str, node_type: str) -> str:
    lower_name = node_name.lower()
    lower_id = node_id.lower()
    if "library" in lower_name or "library" in lower_id:
        return "library"
    if "lab" in lower_name or "laboratory" in lower_name:
        return "laboratory"
    if node_type == "classroom":
        return "classroom"
    if node_type == "office":
        return "office"
    return "facility"


def _extract_room_number(node_id: str, office_map: dict[str, Office]) -> str | None:
    office = office_map.get(node_id)
    if office is not None:
        return office.room
    tail = node_id.rsplit("-", 1)[-1]
    return tail if tail.isdigit() else None


def seed_campus_locations(db: Session) -> None:
    """Idempotently seed CampusLocation records from existing graph & offices.

    Never invents latitude/longitude values and never overwrites records
    that college management may have already updated.
    """
    office_map = {o.id: o for o in db.scalars(select(Office)).all()}

    for entry in OUTDOOR_LANDMARK_SEEDS:
        loc_id = str(entry["id"])
        if db.get(CampusLocation, loc_id) is None:
            db.add(
                CampusLocation(
                    id=loc_id,
                    name=str(entry["name"]),
                    location_type=str(entry["location_type"]),
                    latitude=None,
                    longitude=None,
                    building_id=str(entry["building_id"]) if entry.get("building_id") else None,
                    building_name=str(entry["building_name"]) if entry.get("building_name") else None,
                    floor_number=str(entry["floor_number"]) if entry.get("floor_number") else None,
                    description=str(entry["description"]),
                    entrance_info=str(entry["entrance_info"]) if entry.get("entrance_info") else None,
                    entrance_node_id=str(entry["entrance_node_id"]) if entry.get("entrance_node_id") else None,
                    indoor_node_id=str(entry["indoor_node_id"]) if entry.get("indoor_node_id") else None,
                    is_public=bool(entry["is_public"]),
                    is_entrance=bool(entry["is_entrance"]),
                )
            )

    graph = get_campus_graph()
    for node in graph.nodes.values():
        if node.get("type") not in ("office", "classroom"):
            continue
        node_id = str(node["id"])
        if db.get(CampusLocation, node_id) is not None:
            continue
        building_name = str(node.get("building", ""))
        b_id, entrance_node_id, entrance_info = _BUILDING_ENTRANCE_MAP.get(
            building_name, (None, None, None)
        )
        office = office_map.get(node_id)
        room_no = _extract_room_number(node_id, office_map)
        floor_no = str(node.get("floor", "")) or None
        if office is not None:
            desc = (
                f"{office.name} — {building_name}, Floor {floor_no}, Room {office.room}. "
                f"Timings: {office.timings}."
            )
        else:
            desc = f"{node['name']} — {building_name}, Floor {floor_no}."
        db.add(
            CampusLocation(
                id=node_id,
                name=str(node["name"]),
                location_type=_infer_location_type(
                    node_id, str(node["name"]), str(node.get("type", ""))
                ),
                latitude=None,
                longitude=None,
                building_id=b_id,
                building_name=building_name or None,
                floor_number=floor_no,
                room_number=room_no,
                description=desc,
                entrance_info=entrance_info,
                entrance_node_id=entrance_node_id,
                indoor_node_id=node_id,
                office_id=office.id if office is not None else None,
                is_public=node_id in _PUBLIC_INDOOR_IDS,
                is_entrance=False,
            )
        )

    db.commit()
