from pydantic import BaseModel, Field


class AskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=1000)


class CitationOut(BaseModel):
    title: str
    date: str
    document_id: str


class OfficeSummaryOut(BaseModel):
    name: str
    building: str
    floor: str
    contact: str


class AskResponse(BaseModel):
    answer: str
    citations: list[CitationOut]
    confidence: float
    office: OfficeSummaryOut | None = None
    navigate_to: str | None = None
    abstained: bool
    latency_ms: int


class NotesSummaryRequest(BaseModel):
    document_id: str


class NotesSummaryResponse(BaseModel):
    document_id: str
    title: str
    summary: str
    citations: list[CitationOut]


class NotesAskRequest(BaseModel):
    document_id: str
    question: str = Field(min_length=2, max_length=1000)
