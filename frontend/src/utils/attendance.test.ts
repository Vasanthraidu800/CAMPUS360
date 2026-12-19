import { describe, expect, it } from "vitest";
import { classesNeeded, safeToSkip } from "./attendance";
import en from "../i18n/locales/en.json";
import te from "../i18n/locales/te.json";
import hi from "../i18n/locales/hi.json";

function keys(obj: unknown, prefix = ""): string[] {
  if (obj && typeof obj === "object")
    return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
      keys(v, prefix ? `${prefix}.${k}` : k),
    );
  return [prefix];
}

describe("attendance 75% math", () => {
  it("classes needed: 24/34 (71%) needs 6", () => expect(classesNeeded(24, 34)).toBe(6));
  it("already above threshold needs 0", () => expect(classesNeeded(30, 34)).toBe(0));
  it("safe to skip", () => expect(safeToSkip(34, 40)).toBe(5));
  it("below threshold cannot skip", () => expect(safeToSkip(20, 40)).toBe(0));
});

describe("i18n parity EN/TE/HI", () => {
  it("same keys in all three locales", () => {
    expect(keys(te).sort()).toEqual(keys(en).sort());
    expect(keys(hi).sort()).toEqual(keys(en).sort());
    expect(keys(en).length).toBeGreaterThan(400);
  });
});
