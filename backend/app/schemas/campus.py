from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.campus import DocumentStatus


class OfficeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    building: str
    floor: str
    room: str
    timings: str
    contact_name: str
    contact_phone: str
    contact_email: str


class ServiceListOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    description: str
    category: str
    fee: str
    processing_time: str
    office_id: str
    required_documents: list[str] = Field(default_factory=list)
    procedure_steps: list[str] = Field(default_factory=list)
    office: OfficeOut | None = None
    navigate_to: str | None = None


class ServiceDetailOut(ServiceListOut):
    required_documents: list[str]
    procedure_steps: list[str]
    office: OfficeOut
    navigate_to: str


class ServiceCreate(BaseModel):
    id: str = Field(min_length=2, max_length=80)
    name: str = Field(min_length=2, max_length=160)
    description: str = Field(min_length=5)
    category: str = Field(min_length=2, max_length=80)
    required_documents: list[str] = Field(default_factory=list)
    procedure_steps: list[str] = Field(default_factory=list)
    fee: str = Field(min_length=1, max_length=80)
    processing_time: str = Field(min_length=1, max_length=80)
    office_id: str = Field(min_length=2, max_length=80)


class ServiceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    description: str | None = Field(default=None, min_length=5)
    category: str | None = Field(default=None, min_length=2, max_length=80)
    required_documents: list[str] | None = None
    procedure_steps: list[str] | None = None
    fee: str | None = Field(default=None, min_length=1, max_length=80)
    processing_time: str | None = Field(default=None, min_length=1, max_length=80)
    office_id: str | None = Field(default=None, min_length=2, max_length=80)


class DocumentListOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    category: str
    source: str
    doc_date: date
    office_id: str | None = None
    course_id: str | None = None
    course_code: str | None = None
    course_name: str | None = None
    description: str | None = None
    target: str = "all"
    original_filename: str | None = None
    content_type: str | None = None
    has_file: bool = False
    download_url: str | None = None
    status: DocumentStatus
    created_at: datetime
    chunk_count: int = 0
    indexed: bool = False


class DocumentDetailOut(DocumentListOut):
    file_path: str | None = None
    content_text: str
    created_by: str


class DocumentCreate(BaseModel):
    title: str = Field(min_length=3, max_length=255)
    category: str = Field(min_length=2, max_length=80)
    source: str = Field(min_length=2, max_length=160)
    doc_date: date
    office_id: str | None = None
    course_id: str | None = None
    description: str | None = None
    target: str = Field(default="all", max_length=80)
    content_text: str = Field(min_length=20)
    status: DocumentStatus = DocumentStatus.approved


class OfficeCreate(BaseModel):
    id: str = Field(min_length=2, max_length=80)
    name: str = Field(min_length=2, max_length=160)
    building: str = Field(min_length=2, max_length=120)
    floor: str = Field(min_length=1, max_length=40)
    room: str = Field(min_length=1, max_length=40)
    timings: str = Field(min_length=2, max_length=120)
    contact_name: str = Field(min_length=2, max_length=120)
    contact_phone: str = Field(min_length=5, max_length=40)
    contact_email: str = Field(min_length=5, max_length=255)


class OfficeUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    building: str | None = Field(default=None, min_length=2, max_length=120)
    floor: str | None = Field(default=None, min_length=1, max_length=40)
    room: str | None = Field(default=None, min_length=1, max_length=40)
    timings: str | None = Field(default=None, min_length=2, max_length=120)
    contact_name: str | None = Field(default=None, min_length=2, max_length=120)
    contact_phone: str | None = Field(default=None, min_length=5, max_length=40)
    contact_email: str | None = Field(default=None, min_length=5, max_length=255)
