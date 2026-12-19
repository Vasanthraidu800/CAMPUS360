from __future__ import annotations

import hashlib
import ipaddress
from pathlib import Path
import re
import socket
from urllib.parse import urlparse
import uuid
import zlib

import qrcode

from app.core.config import settings

ALLOWED_CERT_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png"}
_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")
_ALLOWED_SCHEMES = {"http", "https"}


class FileValidationError(ValueError):
    """Raised when an uploaded certificate file fails type, magic-byte, or size validation."""


class UnsafeUrlError(ValueError):
    """Raised when an external URL fails SSRF / safety validation."""


def get_certificate_upload_root() -> Path:
    root = Path(settings.certificate_upload_dir)
    if not root.is_absolute():
        backend_root = Path(__file__).resolve().parents[2]
        root = backend_root / root
    root.mkdir(parents=True, exist_ok=True)
    return root.resolve()


def sanitize_filename(name: str, fallback: str = "certificate.pdf") -> str:
    base = Path(name or fallback).name
    cleaned = _SAFE_NAME_RE.sub("_", base).strip("._")
    return cleaned[:200] if cleaned else fallback


def compute_sha256(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def detect_magic_content_type(raw: bytes, ext: str) -> str:
    """Validate file signature bytes against claimed extension to prevent spoofed uploads."""
    if ext == ".pdf":
        if not raw.startswith(b"%PDF-"):
            raise FileValidationError("File signature does not match PDF format (%PDF-).")
        return "application/pdf"
    if ext in (".jpg", ".jpeg"):
        if not raw.startswith(b"\xff\xd8\xff"):
            raise FileValidationError("File signature does not match JPEG image format.")
        return "image/jpeg"
    if ext == ".png":
        if not raw.startswith(b"\x89PNG\r\n\x1a\n"):
            raise FileValidationError("File signature does not match PNG image format.")
        return "image/png"
    raise FileValidationError(f"Unsupported certificate file type: '{ext}'. Allowed: PDF, JPG, PNG.")


def save_certificate_bytes(filename: str, raw: bytes) -> tuple[str, str, str, str]:
    """Validate and save certificate bytes securely.

    Returns (stored_filename, safe_original_name, content_type, sha256_hash).
    """
    if not raw:
        raise FileValidationError("Uploaded file is empty.")
    if len(raw) > settings.certificate_max_file_bytes:
        max_mb = round(settings.certificate_max_file_bytes / (1024 * 1024), 1)
        raise FileValidationError(f"File exceeds maximum allowed size of {max_mb} MB.")

    safe_original = sanitize_filename(filename)
    ext = Path(safe_original).suffix.lower()
    if ext not in ALLOWED_CERT_EXTENSIONS:
        raise FileValidationError(
            f"Unsupported extension '{ext or 'none'}'. Allowed formats: PDF, JPG, PNG."
        )

    content_type = detect_magic_content_type(raw, ext)
    digest = compute_sha256(raw)
    stored_name = f"{uuid.uuid4().hex}{ext}"

    root = get_certificate_upload_root()
    dest = (root / stored_name).resolve()
    dest.relative_to(root)
    dest.write_bytes(raw)
    return stored_name, safe_original, content_type, digest


def resolve_certificate_file(stored_filename: str | None) -> Path | None:
    """Resolve stored filename strictly inside certificate_upload_dir (prevents path traversal)."""
    if not stored_filename:
        return None
    root = get_certificate_upload_root()
    candidate = (root / Path(stored_filename).name).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None
    if not candidate.is_file():
        return None
    return candidate


def delete_certificate_file(stored_filename: str | None) -> None:
    target = resolve_certificate_file(stored_filename)
    if target is not None:
        try:
            target.unlink()
        except OSError:
            pass


def validate_safe_external_url(url: str, resolve_dns: bool = True) -> str:
    """Validate external URL and block SSRF targets (loopback, private, link-local, metadata IPs)."""
    cleaned = (url or "").strip()
    if not cleaned:
        raise UnsafeUrlError("Empty URL.")
    parsed = urlparse(cleaned)
    if parsed.scheme.lower() not in _ALLOWED_SCHEMES:
        raise UnsafeUrlError(f"Disallowed URL scheme: '{parsed.scheme}'. Only HTTP/HTTPS allowed.")
    if parsed.username or parsed.password:
        raise UnsafeUrlError("URLs containing embedded credentials are not allowed.")
    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise UnsafeUrlError("URL has no hostname.")
    if host in ("localhost", "localhost.localdomain", "metadata.google.internal") or host.endswith(".local"):
        raise UnsafeUrlError("Local/internal hostnames are blocked for SSRF protection.")

    # Direct IP literal check (catch ValueError only on ip_address parse, NOT on UnsafeUrlError!)
    ip_obj = None
    try:
        ip_obj = ipaddress.ip_address(host)
    except ValueError:
        ip_obj = None
    if ip_obj is not None:
        if not ip_obj.is_global:
            raise UnsafeUrlError("Private, loopback, or reserved IP addresses are blocked.")
        return cleaned

    if resolve_dns:
        try:
            infos = socket.getaddrinfo(host, None)
        except socket.gaierror as exc:
            raise UnsafeUrlError(f"Could not resolve hostname '{host}'.") from exc
        for info in infos:
            addr = info[4][0]
            try:
                ip = ipaddress.ip_address(addr)
            except ValueError:
                continue
            if not ip.is_global:
                raise UnsafeUrlError("Hostname resolves to a non-public IP address (SSRF blocked).")
    return cleaned


def _pdf_escape(text: str) -> str:
    ascii_safe = text.encode("latin-1", "replace").decode("latin-1")
    return ascii_safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_qr_png_bytes(payload: str, box_size: int = 8, border: int = 4) -> bytes:
    """Generate a high-contrast PNG QR code with proper quiet zone."""
    from io import BytesIO

    qr = qrcode.QRCode(
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=box_size,
        border=border,
    )
    qr.add_data(payload)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white").convert("RGB")
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _build_qr_rgb_flate(payload: str) -> tuple[int, int, bytes]:
    qr = qrcode.QRCode(
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=6,
        border=4,
    )
    qr.add_data(payload)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white").convert("RGB")
    w, h = img.size
    return w, h, zlib.compress(img.tobytes(), level=9)


def build_minimal_certificate_pdf(
    title: str,
    student_name: str,
    certificate_id: str,
    issuer: str,
    course_name: str,
    issue_date: str,
    expiry_date: str | None = None,
    signatory: str | None = None,
    verification_url: str | None = None,
    qr_payload: str | None = None,
    producer: str = "Campus360 Synthetic Demo Generator",
    note: str = "DEMO CERTIFICATE — SYNTHETIC RECORD FOR HACKATHON DEMONSTRATION",
) -> bytes:
    """Build a valid single-page PDF with real selectable text and optional scannable QR image."""
    lines = [
        (20, 720, "F2", 18, "CERTIFICATE OF ACHIEVEMENT"),
        (20, 696, "F1", 10, note),
        (20, 650, "F2", 15, title),
        (20, 616, "F1", 11, "This certifies that"),
        (20, 588, "F2", 18, student_name),
        (20, 558, "F1", 11, f"has successfully completed: {course_name}"),
        (20, 520, "F2", 11, f"Issuing Organization: {issuer}"),
        (20, 498, "F1", 11, f"Certificate ID: {certificate_id}"),
        (20, 478, "F1", 11, f"Issue Date: {issue_date}"),
    ]
    y = 458
    if expiry_date:
        lines.append((20, y, "F1", 11, f"Expiry Date: {expiry_date}"))
        y -= 20
    if signatory:
        lines.append((20, y, "F1", 11, f"Authorized Signatory: {signatory}"))
        y -= 20
    if verification_url:
        lines.append((20, y, "F1", 9, f"Verify at: {verification_url}"))
        y -= 20
    if qr_payload:
        lines.append((432, 272, "F2", 9, "SCAN QR TO VERIFY"))
    lines.append((20, 80, "F1", 9, "Synthetic sample generated by Campus360 for AI QR Certificate Verification demo."))

    stream_cmds = [
        "0.043 0.122 0.227 rg 0 760 612 32 re f",
        "0.961 0.718 0.0 rg 0 754 612 6 re f",
        "0.043 0.122 0.227 RG 2 w 16 40 580 704 re S",
        "0.043 0.122 0.227 rg",
    ]
    for x, py, font, size, txt in lines:
        stream_cmds.append(f"BT /{font} {size} Tf {x} {py} Td ({_pdf_escape(txt)}) Tj ET")

    qr_obj_bytes: bytes | None = None
    if qr_payload:
        qw, qh, qdata = _build_qr_rgb_flate(qr_payload)
        stream_cmds.append("q 144 0 0 144 416 118 cm /Im1 Do Q")
        qr_obj_bytes = (
            f"8 0 obj << /Type /XObject /Subtype /Image /Width {qw} /Height {qh} "
            f"/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length {len(qdata)} >> stream\n".encode("ascii")
            + qdata
            + b"\nendstream endobj\n"
        )

    content_bytes = "\n".join(stream_cmds).encode("latin-1", "replace")
    xobj_entry = b" /XObject << /Im1 8 0 R >>" if qr_obj_bytes else b""

    objs: list[bytes] = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        (
            b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /Font << /F1 4 0 R /F2 5 0 R >>" + xobj_entry + b" >> /Contents 6 0 R >> endobj\n"
        ),
        b"4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n",
        (
            f"6 0 obj << /Length {len(content_bytes)} >> stream\n".encode("ascii")
            + content_bytes
            + b"\nendstream endobj\n"
        ),
        (
            f"7 0 obj << /Title ({_pdf_escape(title)}) /Producer ({_pdf_escape(producer)}) "
            f"/Creator ({_pdf_escape(producer)}) >> endobj\n"
        ).encode("latin-1", "replace"),
    ]
    if qr_obj_bytes:
        objs.append(qr_obj_bytes)

    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for obj in objs:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(offsets)}\n".encode("ascii"))
    out.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(
        f"trailer << /Size {len(offsets)} /Root 1 0 R /Info 7 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return bytes(out)
