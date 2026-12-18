from datetime import date, datetime
from pydantic import BaseModel, Field

from app.models.academics import NoticePriority, TimetableStatus


class CourseOut(BaseModel):
    id: str
    code: str
    name: str
    department: str

    model_config = {"from_attributes": True}


class TimetableEntryOut(BaseModel):
    id: str
    section: str
    course_id: str
    course_code: str
    course_name: str
    faculty_id: str
    faculty_name: str
    day_of_week: str
    start_time: str
    end_time: str
    room_node_id: str
    room_name: str
    room_building: str | None = None
    room_floor: str | None = None
    navigable: bool = True
    status: TimetableStatus


class TimetableChangeRequest(BaseModel):
    entry_id: str
    room_node_id: str | None = None
    start_time: str | None = None
    end_time: str | None = None
    status: TimetableStatus | None = None
    reason: str | None = None


class SubjectAttendanceOut(BaseModel):
    course_id: str
    course_code: str
    course_name: str
    attended: int
    total: int
    percent: float
    classes_needed_to_75: int
    safe_to_skip: int


class AttendanceMeOut(BaseModel):
    overall_percent: float
    total_attended: int = 0
    total_classes: int = 0
    overall_classes_needed_to_75: int = 0
    overall_safe_to_skip: int = 0
    overall_low_attendance: bool = False
    subjects: list[SubjectAttendanceOut]
    low_attendance_alert: bool
    alerts: list[str]


class AttendanceCalcOut(BaseModel):
    attended: int
    total: int
    threshold: int
    percent: float
    meets_threshold: bool
    classes_needed: int
    safe_to_skip: int
    message: str


class AttendanceMarkItem(BaseModel):
    student_id: str
    present: bool


class AttendanceMarkRequest(BaseModel):
    course_id: str
    date: date
    records: list[AttendanceMarkItem]


class AttendanceMarkResponse(BaseModel):
    course_id: str
    date: str
    inserted: int
    updated: int
    newly_below_75_notified: int


class SectionStudentAttendanceOut(BaseModel):
    student_id: str
    name: str
    email: str
    overall_percent: float
    attended: int = 0
    total: int = 0
    risk_level: str = "safe"  # safe | at_risk (<75) | critical (<65)


class NoticeOut(BaseModel):
    id: str
    title: str
    body: str
    category: str
    priority: NoticePriority
    author_id: str
    author_role: str
    target: str
    created_at: datetime
    is_read: bool


class NoticeCreateRequest(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    body: str = Field(min_length=3)
    category: str = Field(default="General", max_length=64)
    priority: NoticePriority = NoticePriority.normal
    target: str = Field(default="all", max_length=80)


class NoticeReceiptsOut(BaseModel):
    notice_id: str
    total_targeted: int
    read_count: int
    percent_read: float


class NotificationOut(BaseModel):
    id: str
    user_id: str
    type: str
    title: str
    body: str
    related_id: str | None
    is_read: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class UnreadCountOut(BaseModel):
    unread_count: int


class MarkAllReadOut(BaseModel):
    updated: int
    unread_count: int


class AssignmentOut(BaseModel):
    id: str
    course_id: str
    course_code: str
    course_name: str
    faculty_id: str
    faculty_name: str = "Faculty"
    title: str
    description: str
    deadline: datetime
    created_at: datetime
    is_completed: bool = False
    completed_at: datetime | None = None
    deadline_status: str = "upcoming"


class AssignmentCreateRequest(BaseModel):
    course_id: str
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=3)
    deadline: datetime


class AssignmentUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    description: str | None = Field(default=None, min_length=3)
    deadline: datetime | None = None


class AssignmentCompletionRequest(BaseModel):
    completed: bool


class StudentNoteCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1)
    course_id: str | None = None
    resource_url: str | None = Field(default=None, max_length=500)


class StudentNoteUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    content: str | None = Field(default=None, min_length=1)
    course_id: str | None = None
    resource_url: str | None = Field(default=None, max_length=500)


class StudentNoteOut(BaseModel):
    id: str
    student_id: str
    course_id: str | None = None
    course_code: str | None = None
    course_name: str | None = None
    title: str
    content: str
    resource_url: str | None = None
    created_at: datetime
    updated_at: datetime


class CampusEventCreate(BaseModel):
    kind: str = Field(default="event", pattern="^(event|holiday)$")
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(default="", max_length=2000)
    event_date: date
    venue: str = Field(default="", max_length=160)
    target: str = Field(default="all", max_length=80)


class CampusEventOut(BaseModel):
    id: str
    kind: str
    title: str
    description: str
    event_date: date
    venue: str
    target: str
    created_by: str
    created_at: datetime
    model_config = {"from_attributes": True}


class ScheduledTestCreate(BaseModel):
    course_id: str
    section: str = Field(default="CSE-3A", max_length=50)
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(default="", max_length=2000)
    test_date: date
    start_time: str = Field(default="09:00", max_length=16)
    room_node_id: str = Field(default="", max_length=80)


class ScheduledTestOut(BaseModel):
    id: str
    course_id: str
    course_code: str = ""
    course_name: str = ""
    faculty_id: str
    faculty_name: str = "Faculty"
    section: str
    title: str
    description: str
    test_date: date
    start_time: str
    room_node_id: str
    created_at: datetime
    model_config = {"from_attributes": True}
