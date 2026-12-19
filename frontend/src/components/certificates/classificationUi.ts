import type { BadgeTone } from "../ui/Badge";
import type {
  CertificateClassification,
  FacultyReviewStatus,
} from "../../types/certificates";

export const DEMO_SIMULATED_BANNER = "DEMO MODE — SIMULATED ISSUER DATA";

export const CLASSIFICATION_META: Record<
  CertificateClassification,
  { label: string; tone: BadgeTone; bannerClass: string; defaultBanner: string }
> = {
  VERIFIED: {
    label: "Officially Verified",
    tone: "success",
    bannerClass: "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]",
    defaultBanner: "OFFICIALLY VERIFIED — Certificate details match the issuer's records.",
  },
  SUSPECTED_FRAUD: {
    label: "Suspected Fraud",
    tone: "danger",
    bannerClass: "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]",
    defaultBanner:
      "WARNING — Certificate information does not match official issuer records. Suspected fraudulent or altered certificate. Faculty investigation required.",
  },
  MANUAL_REVIEW: {
    label: "Manual Review Required",
    tone: "amber",
    bannerClass: "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]",
    defaultBanner:
      "MANUAL REVIEW REQUIRED — Official authenticity could not be established automatically.",
  },
  PENDING: {
    label: "Pending Verification",
    tone: "neutral",
    bannerClass: "border-[#CBD5E1] bg-[#F8FAFC] text-[#334155]",
    defaultBanner: "PENDING VERIFICATION — Analysis has not finished.",
  },
  LIKELY_VALID: {
    label: "Likely Valid",
    tone: "info",
    bannerClass: "border-[#BFDBFE] bg-[#EFF6FF] text-[#1E40AF]",
    defaultBanner:
      "MANUAL REVIEW REQUIRED — Official authenticity could not be established automatically.",
  },
  SUSPICIOUS: {
    label: "Suspicious",
    tone: "danger",
    bannerClass: "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]",
    defaultBanner:
      "WARNING — Certificate information does not match official issuer records. Suspected fraudulent or altered certificate. Faculty investigation required.",
  },
  UNVERIFIABLE: {
    label: "Unverifiable",
    tone: "neutral",
    bannerClass: "border-[#CBD5E1] bg-[#F8FAFC] text-[#334155]",
    defaultBanner:
      "MANUAL REVIEW REQUIRED — Official authenticity could not be established automatically.",
  },
};

export const FACULTY_STATUS_META: Record<
  FacultyReviewStatus,
  { label: string; tone: BadgeTone }
> = {
  pending: { label: "Pending Review", tone: "neutral" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  info_requested: { label: "Additional Docs Requested", tone: "orange" },
  manual_verification: { label: "Manual Review", tone: "amber" },
};

export function riskSeverityTone(severity: string): BadgeTone {
  if (severity === "high") return "danger";
  if (severity === "medium") return "amber";
  return "neutral";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function shortenUrl(url: string | null | undefined, maxLen = 38): string {
  if (!url) return "";
  try {
    const u = new URL(url);
    const short = `${u.hostname}${u.pathname}`;
    return short.length > maxLen ? `${short.slice(0, maxLen - 1)}…` : short;
  } catch {
    return url.length > maxLen ? `${url.slice(0, maxLen - 1)}…` : url;
  }
}
