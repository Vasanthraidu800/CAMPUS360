import { describe, expect, it } from "vitest";
import { shouldNotify } from "./browserNotifications";

describe("shouldNotify", () => {
  it("notifies only on increase with granted permission", () => {
    expect(shouldNotify(1, 2, "granted")).toBe(true);
    expect(shouldNotify(2, 2, "granted")).toBe(false);
    expect(shouldNotify(3, 1, "granted")).toBe(false);
    expect(shouldNotify(0, 5, "denied")).toBe(false);
    expect(shouldNotify(0, 5, "default")).toBe(false);
    expect(shouldNotify(0, 5, "unsupported")).toBe(false);
  });
});
