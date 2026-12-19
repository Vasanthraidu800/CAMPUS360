from __future__ import annotations

from io import BytesIO
from pathlib import Path
import re
import shutil
from typing import Any

from PIL import ExifTags, Image
from pypdf import PdfReader

# Decompression-bomb safeguard for image uploads
Image.MAX_IMAGE_PIXELS = 25_000_000

_MAX_PDF_PAGES = 10
_MAX_TEXT_CHARS = 25_000
_SUSPICIOUS_EDITOR_RE = re.compile(
    r"(photoshop|gimp|canva|inkscape|illustrator|ilovepdf|pdfescape|sejda|foxit\s+editor|mspaint)",
    re.IGNORECASE,
)
_URL_RE = re.compile(r"https?://[^\s<>\"')]+", re.IGNORECASE)
_CERT_ID_RE = re.compile(
    r"\b(?:certificate\s*(?:id|no\.?|number|#)|cert\s*[-#]?\s*(?:id|no\.?|number|#))\s*[:#-]?\s*([A-Z0-9][A-Z0-9/_-]{4,40})",
    re.IGNORECASE,
)
_ISSUER_RE = re.compile(
    r"(?:issuing\s+organization|issued\s+by|issuer)\s*[:\-]\s*([^\n\r]{3,120})",
    re.IGNORECASE,
)
_STUDENT_RE = re.compile(
    r"(?:this\s+certifies\s+that|awarded\s+to|presented\s+to|student\s+name\s*[:\-])\s*[\n\r]*\s*([A-Za-z][A-Za-z.\s]{2,80})",
    re.IGNORECASE,
)
_COURSE_RE = re.compile(
    r"(?:has\s+successfully\s+completed\s*:?|course\s*(?:name)?\s*[:\-]|program\s*[:\-])\s*([^\n\r]{3,160})",
    re.IGNORECASE,
)
_ISSUE_DATE_RE = re.compile(
    r"(?:issue\s+date|date\s+of\s+issue|issued\s+on)\s*[:\-]\s*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})",
    re.IGNORECASE,
)
_EXPIRY_DATE_RE = re.compile(
    r"(?:expiry\s+date|expiration\s+date|valid\s+until|expires\s+on)\s*[:\-]\s*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})",
    re.IGNORECASE,
)
_SIGNATORY_RE = re.compile(
    r"(?:authorized\s+signatory|signed\s+by|director|registrar)\s*[:\-]\s*([^\n\r]{2,100})",
    re.IGNORECASE,
)
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def sanitize_untrusted_text(text: str) -> str:
    """Strip control characters and truncate untrusted certificate/web text."""
    return _CONTROL_CHARS_RE.sub("", text or "")[:_MAX_TEXT_CHARS]


def _ocr_available() -> bool:
    if not shutil.which("tesseract"):
        return False
    try:
        import pytesseract  # noqa: F401
        return True
    except ImportError:
        return False


def _run_ocr_on_image(img: Image.Image) -> tuple[str, str]:
    """Run pytesseract OCR if installed; otherwise report unavailable honestly."""
    if not _ocr_available():
        return "", "unavailable"
    try:
        import pytesseract
        raw_text = pytesseract.image_to_string(img, timeout=10)
        return sanitize_untrusted_text(raw_text), "completed"
    except Exception:
        return "", "failed"


def extract_document_contents(file_path: Path, content_type: str) -> dict[str, Any]:
    """Extract text, URLs, metadata, and tampering indicators from a PDF/JPG/PNG file.

    Treats all extracted text strictly as untrusted data.
    """
    extracted_text = ""
    embedded_urls: list[str] = []
    metadata: dict[str, Any] = {}
    metadata_flags: list[str] = []
    ocr_status = "not_needed"
    extraction_method = "none"
    page_count = 0

    if content_type == "application/pdf":
        extraction_method = "pypdf"
        reader = PdfReader(str(file_path))
        page_count = len(reader.pages)
        raw_meta = reader.metadata or {}
        for k in ("/Title", "/Author", "/Creator", "/Producer", "/CreationDate", "/ModDate"):
            val = raw_meta.get(k)
            if val is not None:
                metadata[k.lstrip("/")] = sanitize_untrusted_text(str(val))[:250]

        chunks: list[str] = []
        for page in reader.pages[:_MAX_PDF_PAGES]:
            try:
                page_txt = page.extract_text() or ""
                if page_txt.strip():
                    chunks.append(page_txt)
            except Exception:
                pass
            # Extract embedded hyperlink annotations (potential QR / verification URLs)
            try:
                annots = page.get("/Annots") or []
                for annot_ref in annots:
                    annot = annot_ref.get_object()
                    action = annot.get("/A")
                    if action and action.get("/URI"):
                        embedded_urls.append(str(action.get("/URI"))[:500])
            except Exception:
                pass

        extracted_text = sanitize_untrusted_text("\n".join(chunks))
        if len(extracted_text.strip()) < 25:
            # Scanned PDF fallback check
            ocr_status = "unavailable" if not _ocr_available() else "skipped_no_rasterizer"

        # Suspicious PDF metadata checks (review indicators only — NOT proof of forgery)
        creator = str(metadata.get("Creator", ""))
        producer = str(metadata.get("Producer", ""))
        if _SUSPICIOUS_EDITOR_RE.search(creator) or _SUSPICIOUS_EDITOR_RE.search(producer):
            metadata_flags.append(
                f"PDF metadata references editing tool (Creator='{creator}', Producer='{producer}')."
            )
        cdate = str(metadata.get("CreationDate", ""))
        mdate = str(metadata.get("ModDate", ""))
        if cdate and mdate and mdate != cdate:
            metadata_flags.append(
                f"PDF ModDate ({mdate}) differs from CreationDate ({cdate})."
            )
        if page_count > _MAX_PDF_PAGES:
            metadata_flags.append(
                f"PDF has {page_count} pages; only first {_MAX_PDF_PAGES} pages were analyzed."
            )

    elif content_type in ("image/jpeg", "image/png"):
        extraction_method = "pillow"
        raw_bytes = file_path.read_bytes()
        with Image.open(BytesIO(raw_bytes)) as img:
            metadata["format"] = img.format
            metadata["width"] = img.width
            metadata["height"] = img.height
            metadata["mode"] = img.mode
            exif = img.getexif()
            if exif:
                for tag_id, value in exif.items():
                    tag_name = ExifTags.TAGS.get(tag_id, str(tag_id))
                    if tag_name in ("Software", "DateTime", "DateTimeOriginal", "Artist", "Make", "Model"):
                        metadata[tag_name] = sanitize_untrusted_text(str(value))[:200]
            ocr_text, ocr_status = _run_ocr_on_image(img)
            extracted_text = ocr_text
            if ocr_status == "completed":
                extraction_method = "pillow+tesseract_ocr"
            if img.width < 400 or img.height < 250:
                metadata_flags.append(
                    f"Low image resolution ({img.width}x{img.height}px) may reduce legibility."
                )

        software = str(metadata.get("Software", ""))
        if software and _SUSPICIOUS_EDITOR_RE.search(software):
            metadata_flags.append(
                f"Image EXIF Software tag indicates editing software: '{software}'."
            )

    # Extract URLs from visible text as well as PDF annotations
    for match in _URL_RE.findall(extracted_text):
        cleaned_url = match.rstrip(".,;)")
        if cleaned_url not in embedded_urls:
            embedded_urls.append(cleaned_url)

    def _find(pattern: re.Pattern[str]) -> str | None:
        m = pattern.search(extracted_text)
        return sanitize_untrusted_text(m.group(1).strip())[:180] if m else None

    student_name = _find(_STUDENT_RE)
    if student_name:
        student_name = student_name.split("has successfully")[0].strip()

    extracted_qr = next(
        (u for u in embedded_urls if "verify" in u.lower() or "cert" in u.lower() or "qr" in u.lower()),
        None,
    )

    return {
        "extraction_method": extraction_method,
        "ocr_status": ocr_status,
        "page_count": page_count,
        "text_length": len(extracted_text),
        "raw_text_preview": extracted_text[:1200],
        "student_name": student_name,
        "certificate_number": _find(_CERT_ID_RE),
        "issuing_organization": _find(_ISSUER_RE),
        "course_name": _find(_COURSE_RE),
        "issue_date": _find(_ISSUE_DATE_RE),
        "expiry_date": _find(_EXPIRY_DATE_RE),
        "signatory": _find(_SIGNATORY_RE),
        "verification_url": embedded_urls[0] if embedded_urls else None,
        "qr_code": extracted_qr,
        "embedded_urls": embedded_urls[:10],
        "metadata": metadata,
        "metadata_flags": metadata_flags,
    }
