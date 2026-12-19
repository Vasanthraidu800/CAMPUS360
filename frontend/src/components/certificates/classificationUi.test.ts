import { describe, expect, it } from "vitest";
import {
  CLASSIFICATION_META,
  FACULTY_STATUS_META,
  formatBytes,
  riskSeverityTone,
  shortenUrl,
} from "./classificationUi";

describe("certificate verification UI helpers", () => {
  it("maps the 4 core QR outcomes and legacy statuses", () => {
    expect(CLASSIFICATION_META.VERIFIED.tone).toBe("success");
    expect(CLASSIFICATION_META.VERIFIED.defaultBanner).toContain("OFFICIALLY VERIFIED");
    expect(CLASSIFICATION_META.SUSPECTED_FRAUD.tone).toBe("danger");
    expect(CLASSIFICATION_META.SUSPECTED_FRAUD.defaultBanner).toContain("WARNING");
    expect(CLASSIFICATION_META.MANUAL_REVIEW.tone).toBe("amber");
    expect(CLASSIFICATION_META.MANUAL_REVIEW.defaultBanner).toContain("MANUAL REVIEW REQUIRED");
    expect(CLASSIFICATION_META.PENDING.tone).toBe("neutral");
  });

  it("maps all faculty decision states and risk severities", () => {
    expect(FACULTY_STATUS_META.approved.tone).toBe("success");
    expect(FACULTY_STATUS_META.rejected.tone).toBe("danger");
    expect(FACULTY_STATUS_META.info_requested.tone).toBe("orange");
    expect(riskSeverityTone("high")).toBe("danger");
    expect(riskSeverityTone("medium")).toBe("amber");
    expect(riskSeverityTone("low")).toBe("neutral");
  });

  it("formats byte sizes and URLs cleanly", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2.00 MB");
    expect(shortenUrl("https://verify.novara-tech.campus360.example/records/NTI-2026-88412", 40)).toContain(
      "verify.novara-tech.campus360.example"
    );
  });
});
