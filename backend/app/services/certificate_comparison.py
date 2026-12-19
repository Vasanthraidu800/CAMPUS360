from __future__ import annotations

from datetime import datetime
import re
from typing import Any

_PUNCT_RE = re.compile(r"[^a-z0-9\s]+")
_WS_RE = re.compile(r"\s+")


def normalize_text(value: str | None) -> str:
    """Normalize harmless capitalization, punctuation, and extra whitespace only."""
    if not value:
        return ""
    lowered = value.strip().lower()
    no_punct = _PUNCT_RE.sub(" ", lowered)
    return _WS_RE.sub(" ", no_punct).strip()


def normalize_id(value: str | None) -> str:
    """Normalize certificate ID whitespace and casing without altering characters/digits."""
    if not value:
        return ""
    return _WS_RE.sub("", value.strip()).upper()


def normalize_date(value: str | None) -> str:
    """Convert common ISO/DMY date strings to YYYY-MM-DD when unambiguously parseable."""
    if not value:
        return ""
    s = value.strip()
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d", "%B %d, %Y", "%b %d, %Y"):
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            continue
    return s.lower()


def _compare_single(
    field: str,
    label: str,
    submitted: str | None,
    official: str | None,
    mode: str = "text",
) -> dict[str, Any]:
    sub_raw = (submitted or "").strip()
    off_raw = (official or "").strip()

    if not off_raw:
        return {
            "field": field,
            "label": label,
            "submitted": sub_raw or None,
            "official": None,
            "match": None,  # Not provided by issuer source
            "status": "not_available",
            "note": "Field not published by official issuer record.",
        }

    if not sub_raw:
        return {
            "field": field,
            "label": label,
            "submitted": None,
            "official": off_raw,
            "match": False,
            "status": "missing_on_certificate",
            "note": f"Issuer record specifies '{off_raw}', but certificate did not contain this field.",
        }

    if mode == "id":
        ok = normalize_id(sub_raw) == normalize_id(off_raw)
    elif mode == "date":
        ok = normalize_date(sub_raw) == normalize_date(off_raw)
    else:
        ok = normalize_text(sub_raw) == normalize_text(off_raw)

    return {
        "field": field,
        "label": label,
        "submitted": sub_raw,
        "official": off_raw,
        "match": ok,
        "status": "match" if ok else "mismatch",
        "note": (
            "Matches official issuer record."
            if ok
            else f"Mismatch: certificate shows '{sub_raw}' while issuer record shows '{off_raw}'."
        ),
    }


def compare_certificate_fields(
    *,
    submitted: dict[str, str | None],
    official: dict[str, str | None],
) -> dict[str, Any]:
    """Deterministically compare all 6 required certificate fields against official issuer data."""
    comparisons = [
        _compare_single("holder_name", "Holder Name", submitted.get("holder_name"), official.get("holder_name"), mode="text"),
        _compare_single("certificate_id", "Certificate ID", submitted.get("certificate_id"), official.get("certificate_id"), mode="id"),
        _compare_single("issuing_organization", "Issuing Organization", submitted.get("issuing_organization"), official.get("issuing_organization"), mode="text"),
        _compare_single("course_title", "Course / Achievement", submitted.get("course_title"), official.get("course_title"), mode="text"),
        _compare_single("issue_date", "Issue Date", submitted.get("issue_date"), official.get("issue_date"), mode="date"),
    ]
    if submitted.get("expiry_date") or official.get("expiry_date"):
        comparisons.append(
            _compare_single("expiry_date", "Expiry Date", submitted.get("expiry_date"), official.get("expiry_date"), mode="date")
        )

    mismatches = [c["note"] for c in comparisons if c["status"] in ("mismatch", "missing_on_certificate")]
    critical_mismatches = [
        c["note"]
        for c in comparisons
        if c["status"] in ("mismatch", "missing_on_certificate")
        and c["field"] in ("holder_name", "certificate_id", "course_title", "issue_date", "expiry_date")
    ]
    matched_count = sum(1 for c in comparisons if c["status"] == "match")
    compared_count = sum(1 for c in comparisons if c["status"] != "not_available")

    return {
        "comparisons": comparisons,
        "mismatches": mismatches,
        "critical_mismatches": critical_mismatches,
        "matched_count": matched_count,
        "compared_count": compared_count,
        "all_critical_match": compared_count >= 2 and len(critical_mismatches) == 0,
    }
