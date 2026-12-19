from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
import re
from typing import Any, Protocol
from urllib.parse import urlparse

import httpx

from app.core.config import settings
from app.models.certificates import CertificateIssuer
from app.services.certificate_analyzer import sanitize_untrusted_text
from app.services.certificate_storage import UnsafeUrlError, validate_safe_external_url

DEMO_BANNER_LABEL = "DEMO MODE — SIMULATED VERIFICATION"

_CAPTCHA_OR_AUTH_RE = re.compile(
    r"(recaptcha|hcaptcha|turnstile|verify\s+you\s+are\s+human|sign\s+in\s+to\s+continue|login\s+required|password\s+required|access\s+denied)",
    re.IGNORECASE,
)


@dataclass
class EvidenceRecord:
    source_name: str
    source_url: str | None
    source_type: str  # official_registry | official_portal | issuer_website | authorized_api | search_result | metadata_check
    is_official: bool
    is_simulated: bool
    match_status: str  # match | mismatch | partial | unavailable | restricted
    comparison: dict[str, Any] = field(default_factory=dict)
    snippet: str = ""
    retrieved_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


@dataclass
class ProviderOutcome:
    is_simulated: bool
    sources_searched: list[dict[str, Any]] = field(default_factory=list)
    evidence: list[EvidenceRecord] = field(default_factory=list)
    portal_restricted: bool = False
    registry_found: bool = False
    registry_name_match: bool | None = None
    registry_course_match: bool | None = None
    registry_date_match: bool | None = None
    registry_id_mismatch: bool = False
    official_no_public_api: bool = False
    notes: list[str] = field(default_factory=list)


class VerificationProvider(Protocol):
    """Pluggable interface for certificate verification evidence lookup."""

    def verify(
        self,
        *,
        certificate_number: str | None,
        student_name: str,
        course_name: str | None,
        issue_date: str | None,
        verification_url: str | None,
        issuer: CertificateIssuer | None,
    ) -> ProviderOutcome: ...


# Synthetic registry strictly for DEMO MODE (zero real institutions impersonated)
MOCK_SYNTHETIC_REGISTRY: dict[str, dict[str, str]] = {
    "NTI-2026-88412": {
        "issuer_id": "novara-tech",
        "student_name": "Aarav Sharma",
        "course_name": "Applied Machine Learning Foundations",
        "issue_date": "2026-08-14",
        "status": "active",
    },
    "ACA-2026-30941": {
        "issuer_id": "astra-cloud",
        "student_name": "Aarav Sharma",
        "course_name": "Cloud Architecture Associate",
        "issue_date": "2026-09-02",
        "status": "active",
    },
    "MDG-2026-77105": {
        "issuer_id": "meridian-data",
        "student_name": "Priya Nair",
        "course_name": "Data Engineering & SQL Systems",
        "issue_date": "2026-07-20",
        "status": "active",
    },
    "HRC-2026-55210": {
        "issuer_id": "helios-robotics",
        "student_name": "Rohan Verma",
        "course_name": "Embedded Robotics Control",
        "issue_date": "2026-10-05",
        "status": "active",
    },
    # Deliberate mismatch entries for SUSPICIOUS demo scenario
    "NTI-2026-99104": {
        "issuer_id": "novara-tech",
        "student_name": "Siddharth Rao",  # Name mismatch against Rohan Verma
        "course_name": "Cyber Defense Fundamentals",
        "issue_date": "2026-05-11",
        "status": "active",
    },
    "ACA-2026-44002": {
        "issuer_id": "astra-cloud",
        "student_name": "Meghana Kulkarni",  # Name mismatch against Priya Nair
        "course_name": "DevOps Pipeline Automation",
        "issue_date": "2026-06-18",
        "status": "revoked",
    },
}


def _norm(value: str | None) -> str:
    return re.sub(r"\s+", " ", (value or "").strip().lower())


class MockVerificationProvider:
    """Deterministic simulated verification provider for hackathon demonstration.

    Always flags every response with is_simulated=True and DEMO MODE label.
    """

    def verify(
        self,
        *,
        certificate_number: str | None,
        student_name: str,
        course_name: str | None,
        issue_date: str | None,
        verification_url: str | None,
        issuer: CertificateIssuer | None,
    ) -> ProviderOutcome:
        now = datetime.now(timezone.utc)
        outcome = ProviderOutcome(is_simulated=True)
        cert_id = (certificate_number or "").strip().upper()

        if issuer is None:
            outcome.sources_searched.append(
                {
                    "name": "Campus360 Synthetic Issuer Registry (Mock)",
                    "url": "https://registry.campus360.example/issuers",
                    "status": "no_match",
                    "retrieved_at": now.isoformat(),
                    "is_simulated": True,
                }
            )
            outcome.evidence.append(
                EvidenceRecord(
                    source_name="Campus360 Synthetic Issuer Registry (Mock)",
                    source_url="https://registry.campus360.example/issuers",
                    source_type="official_registry",
                    is_official=False,
                    is_simulated=True,
                    match_status="unavailable",
                    snippet=f"[{DEMO_BANNER_LABEL}] Issuer not recognized in synthetic demo registry.",
                    retrieved_at=now,
                )
            )
            outcome.notes.append("Issuer is not listed in the Campus360 synthetic demo registry.")
            return outcome

        portal_url = issuer.verification_portal_url or issuer.official_website
        outcome.sources_searched.append(
            {
                "name": f"{issuer.name} Verification Registry (Simulated)",
                "url": portal_url,
                "status": "queried",
                "retrieved_at": now.isoformat(),
                "is_simulated": True,
            }
        )

        # Scenario: Issuer has no public verification portal
        if not issuer.supports_public_verification:
            outcome.official_no_public_api = True
            outcome.evidence.append(
                EvidenceRecord(
                    source_name=f"{issuer.name} (Simulated)",
                    source_url=issuer.official_website,
                    source_type="issuer_website",
                    is_official=True,
                    is_simulated=True,
                    match_status="unavailable",
                    snippet=f"[{DEMO_BANNER_LABEL}] This synthetic issuer does not offer a public online verification mechanism.",
                    retrieved_at=now,
                )
            )
            outcome.notes.append("Issuer provides no publicly accessible verification portal.")
            return outcome

        # Scenario: Portal requires authentication / CAPTCHA (never bypassed)
        if issuer.id == "kestrel-security":
            outcome.portal_restricted = True
            outcome.evidence.append(
                EvidenceRecord(
                    source_name=f"{issuer.name} Restricted Portal (Simulated)",
                    source_url=portal_url,
                    source_type="official_portal",
                    is_official=True,
                    is_simulated=True,
                    match_status="restricted",
                    snippet=f"[{DEMO_BANNER_LABEL}] Verification portal requires account login / CAPTCHA. Automated verification stopped without bypassing access controls.",
                    retrieved_at=now,
                )
            )
            outcome.notes.append("Official portal requires login or CAPTCHA; routed to MANUAL_REVIEW.")
            return outcome

        # Check deterministic synthetic registry
        reg = MOCK_SYNTHETIC_REGISTRY.get(cert_id)
        if reg is not None:
            outcome.registry_found = True
            name_ok = _norm(reg["student_name"]) == _norm(student_name)
            course_ok = (not course_name) or (_norm(reg["course_name"]) == _norm(course_name)) or (_norm(course_name) in _norm(reg["course_name"]))
            date_ok = (not issue_date) or (reg["issue_date"] == issue_date.strip())
            issuer_ok = reg["issuer_id"] == issuer.id
            status_active = reg.get("status") == "active"

            outcome.registry_name_match = name_ok
            outcome.registry_course_match = course_ok
            outcome.registry_date_match = date_ok

            all_match = name_ok and course_ok and date_ok and issuer_ok and status_active
            if not name_ok or not issuer_ok or not status_active:
                outcome.registry_id_mismatch = True

            comparison = {
                "certificate_id": {"submitted": cert_id, "registry": cert_id, "match": True},
                "student_name": {"submitted": student_name, "registry": reg["student_name"], "match": name_ok},
                "course_name": {"submitted": course_name or "", "registry": reg["course_name"], "match": course_ok},
                "issue_date": {"submitted": issue_date or "", "registry": reg["issue_date"], "match": date_ok},
                "registry_status": {"submitted": "active", "registry": reg.get("status", "unknown"), "match": status_active},
            }
            outcome.evidence.append(
                EvidenceRecord(
                    source_name=f"{issuer.name} Official Registry (Simulated)",
                    source_url=f"{portal_url.rstrip('/')}/records/{cert_id}",
                    source_type="official_registry",
                    is_official=True,
                    is_simulated=True,
                    match_status="match" if all_match else "mismatch",
                    comparison=comparison,
                    snippet=(
                        f"[{DEMO_BANNER_LABEL}] Simulated registry record found for {cert_id} "
                        f"(holder: {reg['student_name']}, status: {reg.get('status')})."
                    ),
                    retrieved_at=now,
                )
            )
            return outcome

        # No exact registry record: distinguish LIKELY_VALID (delay/unavailable) vs ID mismatch vs missing
        if cert_id and issuer.id == "vertex-open":
            outcome.evidence.append(
                EvidenceRecord(
                    source_name=f"{issuer.name} Portal Check (Simulated)",
                    source_url=portal_url,
                    source_type="official_portal",
                    is_official=True,
                    is_simulated=True,
                    match_status="partial",
                    comparison={
                        "certificate_id": {"submitted": cert_id, "registry": "not yet indexed", "match": False},
                        "issuer_domain": {"submitted": verification_url or portal_url, "registry": ", ".join(issuer.trusted_domains), "match": True},
                    },
                    snippet=f"[{DEMO_BANNER_LABEL}] Issuer identity is consistent, but authoritative registry lookup is currently unavailable or pending indexing.",
                    retrieved_at=now,
                )
            )
            outcome.notes.append("Issuer recognized and format consistent, but registry confirmation unavailable.")
            return outcome

        if cert_id and cert_id.startswith("FAKE"):
            outcome.registry_id_mismatch = True
            outcome.evidence.append(
                EvidenceRecord(
                    source_name=f"{issuer.name} Registry Query (Simulated)",
                    source_url=portal_url,
                    source_type="official_registry",
                    is_official=True,
                    is_simulated=True,
                    match_status="mismatch",
                    comparison={
                        "certificate_id": {"submitted": cert_id, "registry": "invalid/unissued format", "match": False},
                    },
                    snippet=f"[{DEMO_BANNER_LABEL}] Certificate ID '{cert_id}' does not conform to simulated issuer numbering.",
                    retrieved_at=now,
                )
            )
            return outcome

        outcome.evidence.append(
            EvidenceRecord(
                source_name=f"{issuer.name} Registry Query (Simulated)",
                source_url=portal_url,
                source_type="official_registry",
                is_official=True,
                is_simulated=True,
                match_status="unavailable",
                snippet=(
                    f"[{DEMO_BANNER_LABEL}] No matching record returned for ID '{cert_id or 'missing'}'. "
                    "Absence in a registry search does not prove a certificate is fake."
                ),
                retrieved_at=now,
            )
        )
        outcome.notes.append("Certificate ID was not found in the simulated registry; manual review recommended.")
        return outcome


class LiveVerificationProvider:
    """SSRF-guarded live verification provider for issuer portals and optional Search API.

    Never bypasses logins, CAPTCHAs, or private portals; never treats untrusted URLs as authoritative.
    """

    def verify(
        self,
        *,
        certificate_number: str | None,
        student_name: str,
        course_name: str | None,
        issue_date: str | None,
        verification_url: str | None,
        issuer: CertificateIssuer | None,
    ) -> ProviderOutcome:
        now = datetime.now(timezone.utc)
        outcome = ProviderOutcome(is_simulated=False)

        if issuer is not None and not issuer.supports_public_verification:
            outcome.official_no_public_api = True
            outcome.notes.append("Registered issuer has no public verification endpoint.")
            return outcome

        # Only fetch trusted issuer-owned verification URLs (never arbitrary untrusted links)
        candidate_url = issuer.verification_portal_url if issuer else None
        if candidate_url and verification_url:
            try:
                parsed = urlparse(verification_url)
                host = (parsed.hostname or "").lower()
                if issuer and any(host == d.lower() or host.endswith(f".{d.lower()}") for d in (issuer.trusted_domains or [])):
                    candidate_url = verification_url
            except ValueError:
                pass

        if candidate_url:
            try:
                safe_url = validate_safe_external_url(candidate_url, resolve_dns=True)
                outcome.sources_searched.append(
                    {
                        "name": issuer.name if issuer else "Issuer Portal",
                        "url": safe_url,
                        "status": "queried",
                        "retrieved_at": now.isoformat(),
                        "is_simulated": False,
                    }
                )
                with httpx.Client(
                    timeout=settings.certificate_verify_timeout_seconds,
                    follow_redirects=False,
                ) as client:
                    resp = client.get(safe_url, headers={"User-Agent": "Campus360-Verifier/1.0"})
                snippet = sanitize_untrusted_text(resp.text[:500])
                if resp.status_code in (401, 403) or _CAPTCHA_OR_AUTH_RE.search(snippet):
                    outcome.portal_restricted = True
                    outcome.evidence.append(
                        EvidenceRecord(
                            source_name=f"{issuer.name} Verification Portal" if issuer else "Verification Portal",
                            source_url=safe_url,
                            source_type="official_portal",
                            is_official=True,
                            is_simulated=False,
                            match_status="restricted",
                            snippet="Portal requires authentication or anti-bot verification; stopped without bypassing.",
                            retrieved_at=now,
                        )
                    )
                elif resp.status_code == 200:
                    id_seen = bool(certificate_number and certificate_number.lower() in resp.text.lower())
                    name_seen = bool(student_name and student_name.lower() in resp.text.lower())
                    if id_seen:
                        outcome.registry_found = True
                        outcome.registry_name_match = name_seen
                    outcome.evidence.append(
                        EvidenceRecord(
                            source_name=f"{issuer.name} Verification Portal" if issuer else "Verification Portal",
                            source_url=safe_url,
                            source_type="official_portal",
                            is_official=True,
                            is_simulated=False,
                            match_status="match" if (id_seen and name_seen) else "partial" if id_seen else "unavailable",
                            snippet=snippet[:240],
                            retrieved_at=now,
                        )
                    )
                else:
                    outcome.notes.append(f"Official verification portal returned HTTP {resp.status_code}.")
            except (UnsafeUrlError, httpx.HTTPError) as exc:
                outcome.notes.append(f"Could not contact verification portal safely: {exc}")

        # Optional pluggable Search API (Google Programmable Search JSON API)
        if settings.certificate_search_api_key and settings.certificate_search_engine_id and certificate_number:
            try:
                query = f'"{certificate_number}" "{issuer.name if issuer else ""}"'.strip()
                with httpx.Client(timeout=settings.certificate_verify_timeout_seconds) as client:
                    s_resp = client.get(
                        "https://www.googleapis.com/customsearch/v1",
                        params={
                            "key": settings.certificate_search_api_key,
                            "cx": settings.certificate_search_engine_id,
                            "q": query,
                            "num": 3,
                        },
                    )
                if s_resp.status_code == 200:
                    items = s_resp.json().get("items") or []
                    outcome.sources_searched.append(
                        {
                            "name": "External Search API",
                            "url": "https://www.googleapis.com/customsearch/v1",
                            "status": f"{len(items)} results",
                            "retrieved_at": now.isoformat(),
                            "is_simulated": False,
                        }
                    )
                    for item in items:
                        link = str(item.get("link") or "")
                        host = (urlparse(link).hostname or "").lower()
                        trusted = bool(
                            issuer
                            and any(host == d.lower() or host.endswith(f".{d.lower()}") for d in (issuer.trusted_domains or []))
                        )
                        outcome.evidence.append(
                            EvidenceRecord(
                                source_name=sanitize_untrusted_text(str(item.get("title") or "Search result"))[:160],
                                source_url=link[:500] or None,
                                source_type="search_result",
                                is_official=trusted,
                                is_simulated=False,
                                match_status="partial" if trusted else "unavailable",
                                snippet=sanitize_untrusted_text(str(item.get("snippet") or ""))[:300],
                                retrieved_at=now,
                            )
                        )
            except httpx.HTTPError as exc:
                outcome.notes.append(f"External search provider error: {exc}")
        elif not candidate_url:
            outcome.notes.append(
                "No live search API credentials or official verification URL configured. "
                "Switch CERTIFICATE_VERIFICATION_MODE=mock for demonstration mode."
            )

        return outcome


def get_verification_provider(mode: str | None = None) -> tuple[VerificationProvider, str]:
    effective = (mode or settings.certificate_verification_mode or "mock").strip().lower()
    if effective == "live":
        return LiveVerificationProvider(), "live"
    return MockVerificationProvider(), "mock"
