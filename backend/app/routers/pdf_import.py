from datetime import date
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import require_role
from app.models.user import User, UserRole
from app.schemas.pdf_import import (
    ImportSectionCounts,
    PdfImportConfirmRequest,
    PdfImportConfirmResponse,
    PdfImportPreviewResponse,
)
from app.services.pdf_import import (
    MAX_PDF_BYTES,
    LLMStructureError,
    MissingLLMKeyError,
    PDFExtractionError,
    cache_preview_pdf,
    confirm_import,
    extract_pdf_text,
    structure_pdf_text,
    validate_import_data,
)

router = APIRouter(prefix="/api/management/import", tags=["management-import"])


@router.post("/pdf", response_model=PdfImportPreviewResponse)
async def preview_pdf_import(
    file: UploadFile = File(...),
    title: str | None = Form(default=None),
    category: str = Form(default="Circular"),
    doc_date: date | None = Form(default=None),
    _: User = Depends(require_role(UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> PdfImportPreviewResponse:
    filename = file.filename or "circular.pdf"
    if Path(filename).suffix.lower() != ".pdf":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Only .pdf files are supported for structured import",
        )

    raw = await file.read()
    if len(raw) > MAX_PDF_BYTES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="PDF file exceeds 10 MB limit",
        )

    try:
        extracted_text = extract_pdf_text(raw)
    except PDFExtractionError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    try:
        structured = structure_pdf_text(extracted_text)
    except MissingLLMKeyError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except LLMStructureError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    warnings = validate_import_data(db, structured)
    import_id = cache_preview_pdf(filename, raw)
    resolved_title = (title or "").strip() or Path(filename).stem.replace("_", " ").replace("-", " ").strip() or "Imported Circular"
    resolved_date = doc_date or date.today()

    counts = ImportSectionCounts(
        notices=len(structured.notices),
        timetable_entries=len(structured.timetable_entries),
        attendance_records=len(structured.attendance_records),
        events=len(structured.events),
        assignments=len(structured.assignments),
        services=len(structured.services),
    )

    return PdfImportPreviewResponse(
        import_id=import_id,
        filename=filename,
        title=resolved_title,
        category=(category or "Circular").strip(),
        doc_date=resolved_date,
        extracted_text=extracted_text,
        data=structured,
        counts=counts,
        warnings=warnings,
    )


@router.post("/confirm", response_model=PdfImportConfirmResponse)
def confirm_pdf_import(
    payload: PdfImportConfirmRequest,
    current_user: User = Depends(require_role(UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> PdfImportConfirmResponse:
    return confirm_import(db, payload, current_user)
