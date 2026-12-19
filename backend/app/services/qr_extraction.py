from __future__ import annotations

from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
import re
from typing import Any
from urllib.parse import urlparse

import cv2
import numpy as np
from PIL import Image
from pypdf import PdfReader
import pypdfium2 as pdfium

Image.MAX_IMAGE_PIXELS = 25_000_000

_MAX_PDF_SCAN_PAGES = 5
_PDF_RENDER_SCALE = 2.5  # ~180 DPI sharp enough for small printed QR codes
_URL_RE = re.compile(r"https?://[^\s<>\"')]+", re.IGNORECASE)
_CERT_CODE_RE = re.compile(r"^[A-Z0-9][A-Z0-9/_-]{4,60}$", re.IGNORECASE)


@dataclass(frozen=True)
class DecodedQR:
    raw_content: str
    content_type: str  # "url" | "certificate_id" | "text"
    source: str  # "image_opencv" | "image_pyzbar" | "pdf_page_opencv" | "pdf_page_pyzbar"
    page_number: int | None = None
    domain: str | None = None
    is_https: bool = False


def _classify_qr_payload(raw: str) -> tuple[str, str | None, bool]:
    cleaned = raw.strip()
    if cleaned.lower().startswith(("http://", "https://")):
        parsed = urlparse(cleaned)
        return "url", (parsed.hostname or "").lower() or None, parsed.scheme.lower() == "https"
    if _CERT_CODE_RE.match(cleaned):
        return "certificate_id", None, False
    return "text", None, False


def _try_pyzbar_decode(gray: np.ndarray) -> list[str]:
    """Use pyzbar when installed AND its native libzbar DLL loads cleanly."""
    try:
        from pyzbar.pyzbar import decode as zbar_decode
    except Exception:
        return []
    try:
        items = zbar_decode(gray)
        return [item.data.decode("utf-8", errors="replace").strip() for item in items if item.data]
    except Exception:
        return []


def _opencv_decode_variants(img_bgr: np.ndarray) -> list[str]:
    """Decode one or multiple QR codes using OpenCV with grayscale & threshold fallbacks."""
    detector = cv2.QRCodeDetector()
    found: list[str] = []

    def _run_on(mat: np.ndarray) -> None:
        # Multi-QR detection first
        try:
            ok, decoded_info, _, _ = detector.detectAndDecodeMulti(mat)
            if ok and decoded_info:
                for val in decoded_info:
                    if val and val.strip():
                        found.append(val.strip())
        except Exception:
            pass
        if found:
            return
        try:
            val, _, _ = detector.detectAndDecode(mat)
            if val and val.strip():
                found.append(val.strip())
        except Exception:
            pass

    _run_on(img_bgr)
    if found:
        return found

    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY) if len(img_bgr.shape) == 3 else img_bgr
    _run_on(gray)
    if found:
        return found

    # Upscale small/low-DPI images before retrying
    h, w = gray.shape[:2]
    if max(h, w) < 1200:
        scaled = cv2.resize(gray, (w * 2, h * 2), interpolation=cv2.INTER_CUBIC)
        _run_on(scaled)
        if found:
            return found

    # High-contrast adaptive threshold for photographed/noisy certificates
    thresh = cv2.adaptiveThreshold(
        gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 10
    )
    _run_on(thresh)
    return found


def _decode_pil_image(img: Image.Image, source_prefix: str, page_number: int | None) -> list[DecodedQR]:
    results: list[DecodedQR] = []
    seen: set[str] = set()
    rgb = img.convert("RGB")
    bgr = cv2.cvtColor(np.array(rgb), cv2.COLOR_RGB2BGR)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)

    # Prefer pyzbar if native libzbar is available (great on angled QRs)
    for raw in _try_pyzbar_decode(gray):
        if raw not in seen:
            seen.add(raw)
            ctype, domain, is_https = _classify_qr_payload(raw)
            results.append(
                DecodedQR(
                    raw_content=raw[:800],
                    content_type=ctype,
                    source=f"{source_prefix}_pyzbar",
                    page_number=page_number,
                    domain=domain,
                    is_https=is_https,
                )
            )

    # Always run OpenCV QRCodeDetector when pyzbar returned nothing
    if not results:
        for raw in _opencv_decode_variants(bgr):
            if raw not in seen:
                seen.add(raw)
                ctype, domain, is_https = _classify_qr_payload(raw)
                results.append(
                    DecodedQR(
                        raw_content=raw[:800],
                        content_type=ctype,
                        source=f"{source_prefix}_opencv",
                        page_number=page_number,
                        domain=domain,
                        is_https=is_https,
                    )
                )

    return results


def _extract_pdf_annotation_urls(file_path: Path) -> list[str]:
    urls: list[str] = []
    try:
        reader = PdfReader(str(file_path))
        for page in reader.pages[:_MAX_PDF_SCAN_PAGES]:
            annots = page.get("/Annots") or []
            for annot_ref in annots:
                try:
                    annot = annot_ref.get_object()
                    action = annot.get("/A")
                    if action and action.get("/URI"):
                        u = str(action.get("/URI")).strip()
                        if u and u not in urls:
                            urls.append(u[:500])
                except Exception:
                    continue
    except Exception:
        pass
    return urls


def extract_qr_codes_from_certificate(
    file_path: Path,
    content_type: str,
) -> dict[str, Any]:
    """Scan uploaded PDF/JPG/PNG certificate for real QR codes using OpenCV (+ Pyzbar if available).

    Renders PDF pages to high-DPI bitmaps via pypdfium2 so embedded vector/raster QR codes are decoded.
    Also extracts hyperlink annotations as secondary explicit verification URLs.
    """
    decoded: list[DecodedQR] = []
    pages_scanned = 0
    explicit_urls: list[str] = []

    if content_type in ("image/jpeg", "image/png"):
        raw = file_path.read_bytes()
        with Image.open(BytesIO(raw)) as img:
            decoded.extend(_decode_pil_image(img, "image", page_number=1))
            pages_scanned = 1
    elif content_type == "application/pdf":
        explicit_urls = _extract_pdf_annotation_urls(file_path)
        pdf = pdfium.PdfDocument(str(file_path))
        try:
            page_count = min(len(pdf), _MAX_PDF_SCAN_PAGES)
            for idx in range(page_count):
                page = pdf[idx]
                try:
                    bitmap = page.render(scale=_PDF_RENDER_SCALE)
                    pil_img = bitmap.to_pil()
                    decoded.extend(_decode_pil_image(pil_img, "pdf_page", page_number=idx + 1))
                    pages_scanned += 1
                finally:
                    page.close()
        finally:
            pdf.close()

    # Deduplicate across pages while keeping first occurrence
    unique_qr: list[dict[str, Any]] = []
    seen_raw: set[str] = set()
    for item in decoded:
        if item.raw_content in seen_raw:
            continue
        seen_raw.add(item.raw_content)
        unique_qr.append(
            {
                "raw_content": item.raw_content,
                "content_type": item.content_type,
                "source": item.source,
                "page_number": item.page_number,
                "domain": item.domain,
                "is_https": item.is_https,
            }
        )

    qr_url = next(
        (q["raw_content"] for q in unique_qr if q["content_type"] == "url"),
        None,
    )
    qr_identifier = next(
        (q["raw_content"] for q in unique_qr if q["content_type"] == "certificate_id"),
        None,
    )

    return {
        "qr_detected": len(unique_qr) > 0,
        "qr_count": len(unique_qr),
        "qr_codes": unique_qr,
        "primary_qr_url": qr_url,
        "primary_qr_identifier": qr_identifier,
        "explicit_annotation_urls": explicit_urls,
        "pages_scanned": pages_scanned,
        "engine": "opencv+pyzbar" if any("pyzbar" in q["source"] for q in unique_qr) else "opencv",
    }
