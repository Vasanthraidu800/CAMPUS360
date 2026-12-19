import { describe, expect, it } from "vitest";
import {
  bearingDegrees,
  extractRoadName,
  formatDistanceLabel,
  formatDurationLabel,
  GpsSmoother,
  haversineDistanceMeters,
  isArrivedAtDestination,
  isReliableHeading,
  matchPositionToRoute,
  normalizeJsRoute,
  OffRouteDetector,
  type ActiveOutdoorRoute,
} from "./outdoorNavigationEngine";
import { formatStepVoicePrompt, VoiceGuidanceController } from "./voiceGuidance";

function makeRoute(): ActiveOutdoorRoute {
  // L-shaped walking route: (17.0000, 78.0000) -> (17.0000, 78.0010) -> (17.0010, 78.0010)
  const p0 = { lat: 17.0, lng: 78.0 };
  const p1 = { lat: 17.0, lng: 78.001 };
  const p2 = { lat: 17.001, lng: 78.001 };
  const leg1 = haversineDistanceMeters(p0, p1);
  const leg2 = haversineDistanceMeters(p1, p2);
  const total = leg1 + leg2;
  return {
    index: 0,
    provider: "google_js_routes",
    label: "Test L-Route",
    distanceMeters: total,
    durationSeconds: 180,
    estimatedMinutes: 3,
    path: [p0, p1, p2],
    cumulativeMeters: [0, leg1, total],
    steps: [
      {
        index: 0,
        instruction: "Head east on Main Campus Road",
        maneuver: "STRAIGHT",
        roadName: "Main Campus Road",
        distanceMeters: leg1,
        durationSeconds: 85,
        startLocation: p0,
        endLocation: p1,
        startCumulativeMeters: 0,
        endCumulativeMeters: leg1,
      },
      {
        index: 1,
        instruction: "Turn left onto Academic Avenue",
        maneuver: "TURN_LEFT",
        roadName: "Academic Avenue",
        distanceMeters: leg2,
        durationSeconds: 95,
        startLocation: p1,
        endLocation: p2,
        startCumulativeMeters: leg1,
        endCumulativeMeters: total,
      },
    ],
  };
}

describe("outdoorNavigationEngine geometry & route progress", () => {
  it("computes haversine distance and cardinal bearing accurately", () => {
    const a = { lat: 17.0, lng: 78.0 };
    const b = { lat: 17.001, lng: 78.0 };
    const d = haversineDistanceMeters(a, b);
    expect(d).toBeGreaterThan(110);
    expect(d).toBeLessThan(112);
    expect(bearingDegrees(a, b)).toBeCloseTo(0, 1);
    expect(bearingDegrees(a, { lat: 17.0, lng: 78.001 })).toBeCloseTo(90, 0);
  });

  it("matches progress along route geometry (not straight-line)", () => {
    const route = makeRoute();
    const midFirstLeg = { lat: 17.0, lng: 78.0005 };
    const m1 = matchPositionToRoute(midFirstLeg, route, 1000);
    expect(m1.crossTrackDistanceMeters).toBeLessThan(1);
    expect(m1.currentStepIndex).toBe(0);
    expect(m1.progressRatio).toBeGreaterThan(0.2);
    expect(m1.progressRatio).toBeLessThan(0.3);
    expect(m1.remainingDistanceMeters).toBeGreaterThan(150);

    const midSecondLeg = { lat: 17.0005, lng: 78.001 };
    const m2 = matchPositionToRoute(midSecondLeg, route, 2000);
    expect(m2.currentStepIndex).toBe(1);
    expect(m2.progressRatio).toBeGreaterThan(0.7);
    expect(m2.remainingDurationSeconds).toBeLessThan(60);
    expect(m2.remainingDurationSeconds).toBeGreaterThan(40);
  });

  it("enforces hysteresis, accuracy guard, and cooldown for off-route rerouting", () => {
    const detector = new OffRouteDetector(30, 3, 35, 15000);
    // Poor accuracy must never trigger reroute
    expect(detector.evaluate(50, 80, 1000)).toBe(false);
    // 1st and 2nd reliable deviations do not trigger yet
    expect(detector.evaluate(45, 10, 2000)).toBe(false);
    expect(detector.evaluate(45, 10, 3000)).toBe(false);
    // Returning on route resets counter
    expect(detector.evaluate(10, 10, 4000)).toBe(false);
    // 3 consecutive reliable deviations trigger reroute
    expect(detector.evaluate(45, 10, 5000)).toBe(false);
    expect(detector.evaluate(45, 10, 6000)).toBe(false);
    expect(detector.evaluate(45, 10, 7000)).toBe(true);
    // Cooldown suppresses repeated triggers immediately after reroute
    detector.markRerouted(7000);
    expect(detector.evaluate(45, 10, 8000)).toBe(false);
    expect(detector.evaluate(45, 10, 9000)).toBe(false);
    expect(detector.evaluate(45, 10, 10000)).toBe(false);
    // After 15s cooldown passes, triggers again
    expect(detector.evaluate(45, 10, 23000)).toBe(true);
  });

  it("checks arrival radius and ignores unreliable accuracy", () => {
    const dest = { lat: 17.0, lng: 78.0 };
    expect(isArrivedAtDestination({ lat: 17.0001, lng: 78.0 }, dest, 8, 18)).toBe(true);
    expect(isArrivedAtDestination({ lat: 17.0001, lng: 78.0 }, dest, 95, 18)).toBe(false);
    expect(isArrivedAtDestination({ lat: 17.001, lng: 78.0 }, dest, 8, 18)).toBe(false);
  });

  it("treats heading as reliable only when moving with valid degrees", () => {
    expect(isReliableHeading(null, 1.5)).toBe(false);
    expect(isReliableHeading(120, 0.2)).toBe(false);
    expect(isReliableHeading(120, 1.2)).toBe(true);
  });

  it("smooths tiny jitter while following genuine movement", () => {
    const smoother = new GpsSmoother();
    const p0 = smoother.update({ lat: 17.0, lng: 78.0 }, 15);
    expect(p0).toEqual({ lat: 17.0, lng: 78.0 });
    const jitter = smoother.update({ lat: 17.00003, lng: 78.0 }, 15);
    expect(jitter.lat - 17.0).toBeLessThan(0.00003);
    const walk = smoother.update({ lat: 17.0004, lng: 78.0 }, 10);
    expect(walk.lat).toBeGreaterThan(17.0003);
  });

  it("normalizes Google Maps JS Route.computeRoutes() objects accurately", () => {
    const normalized = normalizeJsRoute(
      {
        description: "Campus Walkway",
        distanceMeters: 220,
        durationMillis: 165000,
        path: [
          { lat: () => 17.0, lng: () => 78.0 },
          { lat: () => 17.002, lng: () => 78.0 },
        ],
        legs: [
          {
            steps: [
              {
                instructions: "Head <b>north</b> on Central Walk",
                maneuver: "STRAIGHT",
                distanceMeters: 220,
                staticDurationMillis: 165000,
              },
            ],
          },
        ],
      },
      0
    );
    expect(normalized.provider).toBe("google_js_routes");
    expect(normalized.distanceMeters).toBe(220);
    expect(normalized.steps[0].instruction).toBe("Head north on Central Walk");
    expect(normalized.steps[0].roadName).toBe("Central Walk");
    expect(normalized.path).toHaveLength(2);
  });

  it("formats distance, duration, road name, and voice prompts cleanly", () => {
    expect(formatDistanceLabel(84)).toBe("84 m");
    expect(formatDistanceLabel(1340)).toBe("1.3 km");
    expect(formatDurationLabel(45)).toBe("1 min");
    expect(formatDurationLabel(3900)).toBe("1 hr 5 min");
    expect(extractRoadName("Turn right onto Library Lane")).toBe("Library Lane");
    expect(formatStepVoicePrompt("Turn right onto Library Lane", 28, true)).toBe(
      "In 30 meters, turn right onto Library Lane"
    );
    const vc = new VoiceGuidanceController();
    expect(vc.isMuted).toBe(false);
    vc.setMuted(true);
    expect(vc.announce("k1", "Test", "en")).toBe(false);
  });
});
