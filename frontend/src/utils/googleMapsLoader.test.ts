import { describe, expect, it } from "vitest";
import { decodePolyline, formatLocationTypeLabel } from "./googleMapsLoader";

describe("googleMapsLoader helpers", () => {
  it("decodes standard Google encoded polylines accurately", () => {
    const pts = decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(pts).toHaveLength(3);
    expect(pts[0].lat).toBeCloseTo(38.5, 4);
    expect(pts[0].lng).toBeCloseTo(-120.2, 4);
    expect(pts[1].lat).toBeCloseTo(40.7, 4);
    expect(pts[1].lng).toBeCloseTo(-120.95, 4);
    expect(pts[2].lat).toBeCloseTo(43.252, 3);
    expect(pts[2].lng).toBeCloseTo(-126.453, 3);
  });

  it("handles empty polyline safely", () => {
    expect(decodePolyline("")).toEqual([]);
  });

  it("formats campus location types into readable labels", () => {
    expect(formatLocationTypeLabel("academic_block")).toBe("Academic Block");
    expect(formatLocationTypeLabel("gate")).toBe("Main Gate");
    expect(formatLocationTypeLabel("laboratory")).toBe("Laboratory");
    expect(formatLocationTypeLabel("custom_zone")).toBe("custom zone");
  });
});
