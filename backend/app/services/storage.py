from __future__ import annotations

import mimetypes
from pathlib import Path
import re
import uuid

from app.core.config import settings

ALLOWED_EXTENSIONS = {".pdf", ".txt", ".md"}
_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


def get_upload_root() -> Path:
    root = Path(settings.upload_dir)
    if not root.is_absolute():
        # Resolve relative to backend/ directory so CWD does not break downloads
        backend_root = Path(__file__).resolve().parents[2]
        root = backend_root / root
    root.mkdir(parents=True, exist_ok=True)
    return root.resolve()


def sanitize_filename(name: str, fallback: str = "document.txt") -> str:
    base = Path(name or fallback).name
    cleaned = _SAFE_NAME_RE.sub("_", base).strip("._")
    return cleaned[:200] if cleaned else fallback


def guess_content_type(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext == ".md":
        return "text/markdown"
    if ext == ".txt":
        return "text/plain"
    if ext == ".pdf":
        return "application/pdf"
    guessed, _ = mimetypes.guess_type(filename)
    return guessed or "application/octet-stream"


def save_document_bytes(filename: str, raw: bytes) -> tuple[str, str, str]:
    """Save uploaded bytes inside upload_root and return (stored_name, safe_original, content_type)."""
    safe_original = sanitize_filename(filename)
    ext = Path(safe_original).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(f"Unsupported extension: {ext}")
    stored_name = f"{uuid.uuid4().hex}{ext}"
    root = get_upload_root()
    dest = (root / stored_name).resolve()
    dest.relative_to(root)
    dest.write_bytes(raw)
    return stored_name, safe_original, guess_content_type(safe_original)


def ensure_seed_document_file(slug: str, ext: str, text_content: str) -> tuple[str, str, str]:
    """Idempotently persist a seeded document file on disk so downloads serve real stored files."""
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(f"Unsupported extension: {ext}")
    safe_slug = sanitize_filename(slug, fallback="material")
    stored_name = f"seed_{safe_slug}{ext}"
    safe_original = f"{safe_slug}{ext}"
    root = get_upload_root()
    dest = (root / stored_name).resolve()
    dest.relative_to(root)
    if not dest.exists():
        dest.write_text(text_content, encoding="utf-8")
    return stored_name, safe_original, guess_content_type(safe_original)


def resolve_stored_file(file_path: str | None) -> Path | None:
    """Resolve a stored relative filename strictly inside upload_root (prevents path traversal)."""
    if not file_path:
        return None
    root = get_upload_root()
    candidate = (root / Path(file_path).name).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None
    if not candidate.is_file():
        return None
    return candidate


def delete_stored_file(file_path: str | None) -> None:
    target = resolve_stored_file(file_path)
    if target is not None:
        try:
            target.unlink()
        except OSError:
            pass
