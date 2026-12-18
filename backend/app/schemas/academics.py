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
    subjects: list[SubjectAttendanceOut]
    low_attendance_alert: bool
    alerts: list[str]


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


class AssignmentOut(BaseModel):
    id: str
    course_id: str
    course_code: str
    course_name: str
    faculty_id: str
    title: str
    description: str
    deadline: datetime
    created_at: datetime


class AssignmentCreateRequest(BaseModel):
    course_id: str
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=3)
    deadline: datetime
