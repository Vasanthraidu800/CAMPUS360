from datetime import date
from pydantic import BaseModel, Field


class ImportNoticeItem(BaseModel):
    title: str
    body: str
    target_role: str | None = None
    target_section: str | None = None
    priority: str = "normal"


class ImportTimetableItem(BaseModel):
    section: str
    day_of_week: str
    period: str | int
    subject_code: str
    faculty_name: str = ""
    room: str = ""


class ImportAttendanceItem(BaseModel):
    student_roll: str
    subject_code: str
    classes_held: int = Field(ge=0)
    classes_attended: int = Field(ge=0)


class ImportEventItem(BaseModel):
    title: str
    description: str = ""
    date: str
    venue: str = ""


class ImportAssignmentItem(BaseModel):
    title: str
    subject_code: str
    due_date: str
    description: str = ""


class ImportServiceItem(BaseModel):
    name: str
    office_name: str
    description: str = ""
    required_documents: list[str] = Field(default_factory=list)


class StructuredImportData(BaseModel):
    notices: list[ImportNoticeItem] = Field(default_factory=list)
    timetable_entries: list[ImportTimetableItem] = Field(default_factory=list)
    attendance_records: list[ImportAttendanceItem] = Field(default_factory=list)
    events: list[ImportEventItem] = Field(default_factory=list)
    assignments: list[ImportAssignmentItem] = Field(default_factory=list)
    services: list[ImportServiceItem] = Field(default_factory=list)


class ImportSectionCounts(BaseModel):
    notices: int = 0
    timetable_entries: int = 0
    attendance_records: int = 0
    events: int = 0
    assignments: int = 0
    services: int = 0


class PdfImportPreviewResponse(BaseModel):
    import_id: str
    filename: str
    title: str
    category: str
    doc_date: date
    extracted_text: str
    data: StructuredImportData
    counts: ImportSectionCounts
    warnings: list[str] = Field(default_factory=list)


class PdfImportConfirmRequest(BaseModel):
    import_id: str | None = None
    filename: str = "imported.pdf"
    title: str = Field(min_length=2, max_length=255)
    category: str = "Circular"
    doc_date: date
    extracted_text: str = Field(min_length=1)
    data: StructuredImportData


class PdfImportConfirmResponse(BaseModel):
    status: str = "imported"
    filename: str
    document_id: str
    document_title: str
    chunks_indexed: int
    written_counts: ImportSectionCounts
    warnings: list[str] = Field(default_factory=list)
