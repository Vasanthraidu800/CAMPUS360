from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
import json
import re
from typing import Any, Protocol
from urllib.parse import urljoin, urlparse

import httpx

from app.core.config import settings
from app.models.certificates import CertificateIssuer
from app.services.certificate_analyzer import sanitize_untrusted_text
from app.services.certificate_storage import UnsafeUrlError, validate_safe_external_url
from app.services.certificate_verification_providers import (
    EvidenceRecord,
    MOCK_SYNTHETIC_REGISTRY,
)

DEMO_SIMULATED_LABEL = "DEMO MODE — SIMULATED ISSUER DATA"
_MAX_REDIRECT_HOPS = 4

_CAPTCHA_OR_AUTH_RE = re.compile(
    r"(recaptcha|hcaptcha|turnstile|verify\s+you\s+are\s+human|sign\s+in\s+to\s+continue|"
    r"login\s+required|password\s+required|access\s+denied|authenticate\s+to\s+view)",
    re.IGNORECASE,
)
_REVOKED_RE = re.compile(r"\b(revoked|invalid\s+certificate|cancelled|withdrawn|not\s+authentic|expired\s+and\s+revoked)\b", re.IGNORECASE)
_VALID_RE = re.compile(r"\b(officially\s+verified|certificate\s+is\s+valid|status\s*:\s*active|status\s*:\s*valid|verified\s+credential)\b", re.IGNORECASE)

_KV_PATTERNS: dict[str, re.Pattern[str]] = {
    "holder_name": re.compile(
        r"(?:certificate\s+holder|recipient|awarded\s+to|student\s+name|holder\s+name|name)\s*[:\-]\s*([^\n<|]{2,120})",
        re.IGNORECASE,
    ),
    "certificate_id": re.compile(
        r"(?:certificate\s+(?:id|no|number)|credential\s+id|cert\s+id)\s*[:\-#]\s*([A-Z0-9][A-Z0-9/_-]{3,60})",
        re.IGNORECASE,
    ),
    "issuing_organization": re.compile(
        r"(?:issued\s+by|issuing\s+organization|issuer|organization)\s*[:\-]\s*([^\n<|]{2,160})",
        re.IGNORECASE,
    ),
    "course_title": re.compile(
        r"(?:course(?:\s+name|\s+title)?|achievement|program|credential)\s*[:\-]\s*([^\n<|]{2,180})",
        re.IGNORECASE,
    ),
    "issue_date": re.compile(
        r"(?:issue\s+date|issued\s+on|date\s+issued)\s*[:\-]\s*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})",
        re.IGNORECASE,
    ),
    "expiry_date": re.compile(
        r"(?:expiry\s+date|expires\s+on|valid\s+until)\s*[:\-]\s*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})",
        re.IGNORECASE,
    ),
}

_META_TAG_RE = re.compile(
    r"<meta[^>]+(?:property|name)=[\"']([^\"']+)[\"'][^>]+content=[\"']([^\"']+)[\"'][^>]*>",
    re.IGNORECASE,
)
_JSON_LD_RE = re.compile(
    r"<script[^>]+type=[\"']application/ld\+json[\"'][^>]*>(.*?)</script>",
    re.IGNORECASE | re.DOTALL,
)
_TAG_STRIP_RE = re.compile(r"<[^>]+>")


@dataclass
class IssuerVerificationResult:
    adapter_name: str
    is_simulated: bool
    source_name: str
    source_url: str | None
    record_found: bool = False
    record_revoked: bool = False
    explicit_invalid: bool = False
    portal_restricted: bool = False
    unreachable: bool = False
    untrusted_domain: bool = False
    ssrf_blocked: bool = False
    no_public_mechanism: bool = False
    issuer_data: dict[str, str | None] = field(default_factory=dict)
    raw_snippet: str = ""
    redirect_chain: list[str] = field(default_factory=list)
    sources_searched: list[dict[str, Any]] = field(default_factory=list)
    evidence: list[EvidenceRecord] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    retrieved_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


class IssuerAdapter(Protocol):
    """Extensible adapter interface for official institution verification endpoints."""

    name: str

    def supports(self, issuer: CertificateIssuer | None, verification_url: str | None) -> bool: ...

    def verify(
        self,
        *,
        certificate_number: str | None,
        student_name: str,
        course_name: str | None,
        issue_date: str | None,
        expiry_date: str | None,
        verification_url: str | None,
        issuer: CertificateIssuer | None,
    ) -> IssuerVerificationResult: ...


def validate_https_safe_url(url: str, *, resolve_dns: bool = True) -> str:
    """Strictly validate HTTPS URLs and reject HTTP, localhost, private/reserved IPs, or credentials."""
    cleaned = (url or "").strip()
    if not cleaned:
        raise UnsafeUrlError("Verification URL is empty.")
    parsed = urlparse(cleaned)
    if parsed.scheme.lower() != "https":
        raise UnsafeUrlError(
            f"Only HTTPS verification URLs are permitted (got '{parsed.scheme or 'none'}://')."
        )
    return validate_safe_external_url(cleaned, resolve_dns=resolve_dns)


def is_trusted_issuer_url(url: str, issuer: CertificateIssuer | None) -> bool:
    if not issuer or not url:
        return False
    try:
        host = (urlparse(url).hostname or "").lower()
    except ValueError:
        return False
    if not host:
        return False
    return any(
        host == domain.lower() or host.endswith(f".{domain.lower()}")
        for domain in (issuer.trusted_domains or [])
    )


def safe_https_fetch(url: str) -> tuple[httpx.Response, str, list[str]]:
    """Fetch an HTTPS URL while validating EVERY redirect hop against SSRF protections."""
    current = validate_https_safe_url(url, resolve_dns=True)
    chain: list[str] = [current]

    with httpx.Client(
        timeout=settings.certificate_verify_timeout_seconds,
        follow_redirects=False,
        headers={"User-Agent": "Campus360-CertificateVerifier/2.0"},
    ) as client:
        for _ in range(_MAX_REDIRECT_HOPS + 1):
            resp = client.get(current)
            if resp.status_code in (301, 302, 303, 307, 308):
                location = resp.headers.get("location")
                if not location:
                    raise UnsafeUrlError("Redirect response missing Location header.")
                next_url = urljoin(current, location.strip())
                current = validate_https_safe_url(next_url, resolve_dns=True)
                chain.append(current)
                continue
            return resp, current, chain

    raise UnsafeUrlError(f"Exceeded maximum redirect hops ({_MAX_REDIRECT_HOPS}).")


def _extract_fields_from_json_payload(payload: Any) -> dict[str, str | None]:
    """Extract normalized certificate fields from a JSON verification API or JSON-LD block."""
    if not isinstance(payload, dict):
        return {}
    key_map = {
        "holder_name": ("holder_name", "recipient_name", "recipient", "student_name", "name"),
        "certificate_id": ("certificate_id", "credential_id", "certificate_number", "identifier", "id"),
        "issuing_organization": ("issuing_organization", "issuer_name", "issuer", "organization"),
        "course_title": ("course_title", "course_name", "credential_name", "achievement", "title"),
        "issue_date": ("issue_date", "issued_on", "dateIssued", "issuedOn"),
        "expiry_date": ("expiry_date", "expires_on", "expires", "validUntil"),
        "status": ("status", "credential_status", "state"),
    }
    out: dict[str, str | None] = {}
    for target, aliases in key_map.items():
        for alias in aliases:
            val = payload.get(alias)
            if isinstance(val, dict) and val.get("name"):
                out[target] = sanitize_untrusted_text(str(val["name"]))[:180]
                break
            if isinstance(val, str) and val.strip():
                out[target] = sanitize_untrusted_text(val.strip())[:180]
                break
    return out


def _parse_public_verification_body(body: str, content_type: str) -> tuple[dict[str, str | None], bool, bool]:
    """Parse public JSON, JSON-LD, meta tags, and plain key-value text from issuer response.

    Returns (extracted_fields, explicitly_revoked_or_invalid, confirms_valid).
    """
    extracted: dict[str, str | None] = {}
    if "application/json" in (content_type or "").lower():
        try:
            data = json.loads(body)
            extracted.update(_extract_fields_from_json_payload(data))
        except json.JSONDecodeError:
            pass
    else:
        for block in _JSON_LD_RE.findall(body[:150_000]):
            try:
                ld = json.loads(block.strip())
                extracted.update({k: v for k, v in _extract_fields_from_json_payload(ld).items() if v})
            except json.JSONDecodeError:
                continue

        meta_map = {k.lower(): sanitize_untrusted_text(v) for k, v in _META_TAG_RE.findall(body[:50_000])}
        if not extracted.get("course_title") and meta_map.get("og:title"):
            extracted["course_title"] = meta_map["og:title"][:180]
        if not extracted.get("issuing_organization") and meta_map.get("og:site_name"):
            extracted["issuing_organization"] = meta_map["og:site_name"][:180]

        plain = _TAG_STRIP_RE.sub("\n", body[:150_000])
        plain = sanitize_untrusted_text(plain)
        for field_name, pattern in _KV_PATTERNS.items():
            if not extracted.get(field_name):
                m = pattern.search(plain)
                if m:
                    extracted[field_name] = sanitize_untrusted_text(m.group(1).strip())[:180]

    raw_status = (extracted.get("status") or "").strip().lower()
    is_revoked = raw_status in ("revoked", "invalid", "cancelled", "withdrawn") or bool(
        _REVOKED_RE.search(body[:80_000])
    )
    confirms_valid = (
        raw_status in ("active", "valid", "verified") or bool(_VALID_RE.search(body[:80_000]))
    ) and not is_revoked
    return extracted, is_revoked, confirms_valid


# Registry for custom institution-specific adapters
_CUSTOM_ADAPTERS: list[IssuerAdapter] = []


def register_issuer_adapter(adapter: IssuerAdapter) -> None:
    """Register an issuer-specific verification adapter (e.g., DigiLocker/API integration)."""
    _CUSTOM_ADAPTERS.append(adapter)


class GenericPublicWebIssuerAdapter:
    """SSRF-safe HTTPS-only adapter for public JSON / JSON-LD / HTML issuer verification pages."""

    name = "generic_https_public_web"

    def supports(self, issuer: CertificateIssuer | None, verification_url: str | None) -> bool:
        return bool(verification_url or (issuer and issuer.verification_portal_url))

    def verify(
        self,
        *,
        certificate_number: str | None,
        student_name: str,
        course_name: str | None,
        issue_date: str | None,
        expiry_date: str | None,
        verification_url: str | None,
        issuer: CertificateIssuer | None,
    ) -> IssuerVerificationResult:
        now = datetime.now(timezone.utc)
        target_url = (verification_url or (issuer.verification_portal_url if issuer else None) or "").strip()
        source_name = issuer.name if issuer else "Official Verification Portal"

        result = IssuerVerificationResult(
            adapter_name=self.name,
            is_simulated=False,
            source_name=source_name,
            source_url=target_url or None,
            retrieved_at=now,
        )

        if issuer is not None and not issuer.supports_public_verification:
            result.no_public_mechanism = True
            result.notes.append("Registered issuer does not expose a public verification endpoint.")
            return result

        if not target_url:
            result.notes.append("No QR verification URL or official issuer verification URL available.")
            return result

        # Step 1: Reject non-HTTPS or unsafe SSRF URLs strictly before connecting
        try:
            validate_https_safe_url(target_url, resolve_dns=False)
        except UnsafeUrlError as exc:
            result.ssrf_blocked = True
            result.notes.append(f"Verification URL rejected by security policy: {exc}")
            result.evidence.append(
                EvidenceRecord(
                    source_name=source_name,
                    source_url=target_url[:500],
                    source_type="official_portal",
                    is_official=False,
                    is_simulated=False,
                    match_status="restricted",
                    snippet=f"Blocked unsafe URL before connecting: {exc}",
                    retrieved_at=now,
                )
            )
            return result

        # Step 2: Check whether URL domain matches a trusted registered issuer domain
        domain_trusted = is_trusted_issuer_url(target_url, issuer)
        if not domain_trusted:
            result.untrusted_domain = True
            result.notes.append(
                "QR/verification URL domain is not registered in Campus360's trusted issuer registry. "
                "Automatic verification cannot confirm authenticity for unverified domains."
            )
            result.sources_searched.append(
                {
                    "name": source_name,
                    "url": target_url,
                    "status": "untrusted_domain",
                    "retrieved_at": now.isoformat(),
                    "is_simulated": False,
                }
            )
            result.evidence.append(
                EvidenceRecord(
                    source_name=source_name,
                    source_url=target_url[:500],
                    source_type="official_portal",
                    is_official=False,
                    is_simulated=False,
                    match_status="unavailable",
                    snippet="URL domain is not present in trusted issuer registry; routed to MANUAL_REVIEW.",
                    retrieved_at=now,
                )
            )
            return result

        # Step 3: Safe HTTPS fetch validating every redirect hop
        try:
            resp, final_url, chain = safe_https_fetch(target_url)
            result.source_url = final_url
            result.redirect_chain = chain
            # Verify final redirect destination stayed on trusted issuer domain!
            if not is_trusted_issuer_url(final_url, issuer):
                result.untrusted_domain = True
                result.notes.append(
                    f"Verification URL redirected outside trusted issuer domain to '{final_url}'."
                )
                return result
        except UnsafeUrlError as exc:
            result.ssrf_blocked = True
            result.notes.append(f"Blocked unsafe redirect or target host: {exc}")
            return result
        except httpx.HTTPError as exc:
            result.unreachable = True
            result.notes.append(f"Could not reach official verification endpoint: {exc}")
            result.sources_searched.append(
                {
                    "name": source_name,
                    "url": target_url,
                    "status": "unreachable",
                    "retrieved_at": now.isoformat(),
                    "is_simulated": False,
                }
            )
            result.evidence.append(
                EvidenceRecord(
                    source_name=source_name,
                    source_url=target_url[:500],
                    source_type="official_portal",
                    is_official=True,
                    is_simulated=False,
                    match_status="unavailable",
                    snippet=f"Official verification portal could not be reached ({type(exc).__name__}).",
                    retrieved_at=now,
                )
            )
            return result

        result.sources_searched.append(
            {
                "name": source_name,
                "url": final_url,
                "status": f"http_{resp.status_code}",
                "retrieved_at": now.isoformat(),
                "is_simulated": False,
            }
        )

        raw_body = resp.text[:150_000]
        snippet = sanitize_untrusted_text(raw_body[:400])
        result.raw_snippet = snippet

        if resp.status_code in (401, 403) or _CAPTCHA_OR_AUTH_RE.search(raw_body[:30_000]):
            result.portal_restricted = True
            result.notes.append(
                "Official verification portal requires authentication or CAPTCHA; stopped without bypassing."
            )
            result.evidence.append(
                EvidenceRecord(
                    source_name=source_name,
                    source_url=final_url,
                    source_type="official_portal",
                    is_official=True,
                    is_simulated=False,
                    match_status="restricted",
                    snippet="Login/CAPTCHA gate detected on issuer portal. Routed to MANUAL_REVIEW.",
                    retrieved_at=now,
                )
            )
            return result

        if resp.status_code != 200:
            result.unreachable = True
            result.notes.append(f"Official verification portal returned HTTP {resp.status_code}.")
            result.evidence.append(
                EvidenceRecord(
                    source_name=source_name,
                    source_url=final_url,
                    source_type="official_portal",
                    is_official=True,
                    is_simulated=False,
                    match_status="unavailable",
                    snippet=f"Verification portal returned HTTP {resp.status_code}.",
                    retrieved_at=now,
                )
            )
            return result

        extracted, is_revoked, confirms_valid = _parse_public_verification_body(
            raw_body, resp.headers.get("content-type", "")
        )
        result.issuer_data = {
            "holder_name": extracted.get("holder_name"),
            "certificate_id": extracted.get("certificate_id"),
            "issuing_organization": extracted.get("issuing_organization") or (issuer.name if issuer else None),
            "course_title": extracted.get("course_title"),
            "issue_date": extracted.get("issue_date"),
            "expiry_date": extracted.get("expiry_date"),
            "status": extracted.get("status") or ("revoked" if is_revoked else "active" if confirms_valid else "unknown"),
        }

        has_identity_fields = sum(
            1 for k in ("holder_name", "certificate_id", "course_title", "issue_date") if result.issuer_data.get(k)
        )
        if is_revoked:
            result.record_found = True
            result.record_revoked = True
            match_status = "mismatch"
        elif confirms_valid and has_identity_fields >= 2:
            result.record_found = True
            match_status = "partial"  # Final match determined by deterministic comparison engine
        elif has_identity_fields >= 2:
            result.record_found = True
            match_status = "partial"
        else:
            result.notes.append(
                "Official page loaded, but structured certificate fields could not be reliably extracted."
            )
            match_status = "unavailable"

        result.evidence.append(
            EvidenceRecord(
                source_name=source_name,
                source_url=final_url,
                source_type="official_portal",
                is_official=True,
                is_simulated=False,
                match_status=match_status,
                comparison={"extracted_fields": result.issuer_data},
                snippet=snippet[:260],
                retrieved_at=now,
            )
        )
        return result


class MockIssuerAdapter:
    """Deterministic simulated issuer adapter for hackathon demo (`CERTIFICATE_VERIFICATION_MODE=mock`).

    Always marks every output with is_simulated=True and DEMO_SIMULATED_LABEL.
    """

    name = "mock_synthetic_issuer_adapter"

    def supports(self, issuer: CertificateIssuer | None, verification_url: str | None) -> bool:
        return True

    def verify(
        self,
        *,
        certificate_number: str | None,
        student_name: str,
        course_name: str | None,
        issue_date: str | None,
        expiry_date: str | None,
        verification_url: str | None,
        issuer: CertificateIssuer | None,
    ) -> IssuerVerificationResult:
        now = datetime.now(timezone.utc)
        cert_id = (certificate_number or "").strip().upper()
        portal_url = verification_url or (issuer.verification_portal_url if issuer else None) or (
            issuer.official_website if issuer else "https://registry.campus360.example/issuers"
        )
        source_name = (
            f"{issuer.name} Registry (Simulated)"
            if issuer
            else "Campus360 Synthetic Issuer Registry (Mock)"
        )
        result = IssuerVerificationResult(
            adapter_name=self.name,
            is_simulated=True,
            source_name=source_name,
            source_url=portal_url,
            retrieved_at=now,
        )

        # Reject unsafe/non-HTTPS URLs even in mock mode to demonstrate real SSRF hygiene
        if verification_url:
            try:
                validate_https_safe_url(verification_url, resolve_dns=False)
            except UnsafeUrlError as exc:
                result.ssrf_blocked = True
                result.notes.append(f"Verification URL rejected by security policy: {exc}")
                result.evidence.append(
                    EvidenceRecord(
                        source_name=source_name,
                        source_url=verification_url[:500],
                        source_type="official_portal",
                        is_official=False,
                        is_simulated=True,
                        match_status="restricted",
                        snippet=f"[{DEMO_SIMULATED_LABEL}] Blocked unsafe URL: {exc}",
                        retrieved_at=now,
                    )
                )
                return result

        if issuer is None:
            result.untrusted_domain = bool(verification_url)
            result.unreachable = bool(verification_url and "unreachable" in verification_url.lower())
            result.sources_searched.append(
                {
                    "name": source_name,
                    "url": portal_url,
                    "status": "unknown_issuer",
                    "retrieved_at": now.isoformat(),
                    "is_simulated": True,
                }
            )
            result.evidence.append(
                EvidenceRecord(
                    source_name=source_name,
                    source_url=portal_url,
                    source_type="official_registry",
                    is_official=False,
                    is_simulated=True,
                    match_status="unavailable",
                    snippet=f"[{DEMO_SIMULATED_LABEL}] Issuer is not registered in the synthetic demo registry.",
                    retrieved_at=now,
                )
            )
            result.notes.append("Issuer is not listed in the Campus360 synthetic demo registry.")
            return result

        # Check URL domain trust if a QR/verification URL is provided
        if verification_url and not is_trusted_issuer_url(verification_url, issuer):
            result.untrusted_domain = True

        result.sources_searched.append(
            {
                "name": source_name,
                "url": portal_url,
                "status": "queried",
                "retrieved_at": now.isoformat(),
                "is_simulated": True,
            }
        )

        # Scenario: No public verification portal
        if not issuer.supports_public_verification:
            result.no_public_mechanism = True
            result.evidence.append(
                EvidenceRecord(
                    source_name=source_name,
                    source_url=issuer.official_website,
                    source_type="issuer_website",
                    is_official=True,
                    is_simulated=True,
                    match_status="unavailable",
                    snippet=f"[{DEMO_SIMULATED_LABEL}] Synthetic issuer does not expose a public online verification endpoint.",
                    retrieved_at=now,
                )
            )
            result.notes.append("Issuer provides no publicly accessible verification portal.")
            return result

        # Scenario: Login / CAPTCHA gate (never bypassed)
        if issuer.id == "kestrel-security":
            result.portal_restricted = True
            result.evidence.append(
                EvidenceRecord(
                    source_name=f"{issuer.name} Restricted Portal (Simulated)",
                    source_url=portal_url,
                    source_type="official_portal",
                    is_official=True,
                    is_simulated=True,
                    match_status="restricted",
                    snippet=(
                        f"[{DEMO_SIMULATED_LABEL}] Portal requires login/CAPTCHA. "
                        "Automated check stopped cleanly without bypassing access controls."
                    ),
                    retrieved_at=now,
                )
            )
            result.notes.append("Official portal requires login or CAPTCHA; routed to MANUAL_REVIEW.")
            return result

        # Scenario: Simulated unreachable / indexing-delay verification website
        if verification_url and "unreachable" in verification_url.lower():
            result.unreachable = True
            result.evidence.append(
                EvidenceRecord(
                    source_name=source_name,
                    source_url=portal_url,
                    source_type="official_portal",
                    is_official=True,
                    is_simulated=True,
                    match_status="unavailable",
                    snippet=(
                        f"[{DEMO_SIMULATED_LABEL}] Simulated verification endpoint timed out / returned 503. "
                        "Unreachable URLs never trigger a fraud warning automatically."
                    ),
                    retrieved_at=now,
                )
            )
            result.notes.append("Issuer verification website is currently unreachable.")
            return result

        # Synthetic registry lookup (using certificate ID from cert or QR URL path)
        lookup_id = cert_id
        if not lookup_id and verification_url:
            tail = urlparse(verification_url).path.rstrip("/").split("/")[-1]
            if tail:
                lookup_id = tail.upper()

        reg = MOCK_SYNTHETIC_REGISTRY.get(lookup_id)
        if reg is not None:
            result.record_found = True
            reg_status = reg.get("status", "active")
            result.record_revoked = reg_status == "revoked"
            # Preserve issuer expiry if present in demo registry, otherwise omit (not_available)
            reg_expiry = reg.get("expiry_date")
            result.issuer_data = {
                "holder_name": reg["student_name"],
                "certificate_id": lookup_id,
                "issuing_organization": issuer.name,
                "course_title": reg["course_name"],
                "issue_date": reg["issue_date"],
                "expiry_date": reg_expiry,
                "status": reg_status,
            }
            record_url = f"{(issuer.verification_portal_url or portal_url).rstrip('/')}/records/{lookup_id}"
            result.source_url = verification_url if (verification_url and not result.untrusted_domain) else record_url
            result.evidence.append(
                EvidenceRecord(
                    source_name=f"{issuer.name} Official Registry (Simulated)",
                    source_url=record_url,
                    source_type="official_registry",
                    is_official=True,
                    is_simulated=True,
                    match_status="mismatch" if result.record_revoked else "partial",
                    comparison={"registry_record": result.issuer_data},
                    snippet=(
                        f"[{DEMO_SIMULATED_LABEL}] Simulated issuer record found for {lookup_id}: "
                        f"holder={reg['student_name']}, status={reg_status}."
                    ),
                    retrieved_at=now,
                )
            )
            return result

        # Explicit invalid ID issued by mock issuer
        if lookup_id and lookup_id.startswith("FAKE"):
            result.explicit_invalid = True
            result.issuer_data = {
                "holder_name": None,
                "certificate_id": lookup_id,
                "issuing_organization": issuer.name,
                "course_title": None,
                "issue_date": None,
                "expiry_date": None,
                "status": "invalid",
            }
            result.evidence.append(
                EvidenceRecord(
                    source_name=f"{issuer.name} Official Registry (Simulated)",
                    source_url=portal_url,
                    source_type="official_registry",
                    is_official=True,
                    is_simulated=True,
                    match_status="mismatch",
                    comparison={"certificate_id": lookup_id, "registry_status": "invalid"},
                    snippet=(
                        f"[{DEMO_SIMULATED_LABEL}] Issuer registry explicitly reported '{lookup_id}' "
                        "as invalid / never issued."
                    ),
                    retrieved_at=now,
                )
            )
            result.notes.append(f"Issuer explicitly reported certificate ID '{lookup_id}' as invalid.")
            return result

        # Vertex Open Learning indexing delay or not found -> MANUAL_REVIEW (never fraud!)
        if issuer.id == "vertex-open":
            result.notes.append("Issuer portal indicates record is pending batch indexing; manual verification required.")
            snippet_msg = (
                f"[{DEMO_SIMULATED_LABEL}] Official portal acknowledged issuer identity, "
                "but record indexing is pending. Routed to MANUAL_REVIEW."
            )
        else:
            result.notes.append("No matching record found in synthetic issuer registry; manual verification required.")
            snippet_msg = (
                f"[{DEMO_SIMULATED_LABEL}] No record returned for '{lookup_id or 'missing'}'. "
                "Absence in a registry does not prove forgery."
            )

        result.evidence.append(
            EvidenceRecord(
                source_name=source_name,
                source_url=portal_url,
                source_type="official_registry",
                is_official=True,
                is_simulated=True,
                match_status="unavailable",
                snippet=snippet_msg,
                retrieved_at=now,
            )
        )
        return result


def verify_with_issuer(
    *,
    mode: str,
    certificate_number: str | None,
    student_name: str,
    course_name: str | None,
    issue_date: str | None,
    expiry_date: str | None,
    verification_url: str | None,
    issuer: CertificateIssuer | None,
) -> IssuerVerificationResult:
    """Dispatch issuer verification to mock adapter (demo mode) or registered/generic live HTTPS adapter."""
    if mode != "live":
        return MockIssuerAdapter().verify(
            certificate_number=certificate_number,
            student_name=student_name,
            course_name=course_name,
            issue_date=issue_date,
            expiry_date=expiry_date,
            verification_url=verification_url,
            issuer=issuer,
        )

    for adapter in _CUSTOM_ADAPTERS:
        if adapter.supports(issuer, verification_url):
            return adapter.verify(
                certificate_number=certificate_number,
                student_name=student_name,
                course_name=course_name,
                issue_date=issue_date,
                expiry_date=expiry_date,
                verification_url=verification_url,
                issuer=issuer,
            )

    return GenericPublicWebIssuerAdapter().verify(
        certificate_number=certificate_number,
        student_name=student_name,
        course_name=course_name,
        issue_date=issue_date,
        expiry_date=expiry_date,
        verification_url=verification_url,
        issuer=issuer,
    )
