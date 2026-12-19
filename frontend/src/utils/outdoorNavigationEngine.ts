import type { LatLng, OutdoorRouteOption, OutdoorRouteStep } from "../types/navigation";

export type NavigationSessionState =
  | "IDLE"
  | "DESTINATION_SELECTED"
  | "ROUTE_LOADING"
  | "ROUTE_READY"
  | "NAVIGATING"
  | "REROUTING"
  | "ARRIVED"
  | "STOPPED"
  | "ERROR";

export interface NormalizedRouteStep {
  index: number;
  instruction: string;
  maneuver: string | null;
  roadName: string | null;
  distanceMeters: number;
  durationSeconds: number;
  startLocation: LatLng | null;
  endLocation: LatLng | null;
  startCumulativeMeters: number;
  endCumulativeMeters: number;
}

export interface ActiveOutdoorRoute {
  index: number;
  provider: "google_js_routes" | "google_routes_v2";
  label: string;
  distanceMeters: number;
  durationSeconds: number;
  estimatedMinutes: number;
  path: LatLng[];
  cumulativeMeters: number[];
  steps: NormalizedRouteStep[];
  encodedPolyline?: string;
}

export interface RouteMatchResult {
  closestPoint: LatLng;
  segmentIndex: number;
  crossTrackDistanceMeters: number;
  distanceTraveledMeters: number;
  remainingDistanceMeters: number;
  progressRatio: number;
  currentStepIndex: number;
  distanceToNextManeuverMeters: number;
  remainingDurationSeconds: number;
  etaTimestampMs: number;
}

export interface RecentDestination {
  id: string;
  name: string;
  subtitle?: string;
  kind: "campus" | "external";
  lat?: number | null;
  lng?: number | null;
  timestamp: number;
}

const EARTH_RADIUS_M = 6371000;
const DEFAULT_WALK_SPEED_MPS = 1.35; // ~4.86 km/h fallback when step durations are absent
const RECENT_DEST_STORAGE_KEY = "campus360_recent_nav_destinations";
const MAX_RECENT_DESTINATIONS = 6;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/**
 * WGS84 spherical distance between two coordinates in meters.
 */
export function haversineDistanceMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Initial compass bearing from point a to point b in degrees [0, 360).
 */
export function bearingDegrees(a: LatLng, b: LatLng): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Project point p onto segment [a, b] using local equirectangular tangent plane.
 */
export function projectPointOntoSegment(
  p: LatLng,
  a: LatLng,
  b: LatLng
): { point: LatLng; t: number; distanceMeters: number } {
  const refLatRad = toRad((a.lat + b.lat) / 2);
  const metersPerDegLat = (Math.PI * EARTH_RADIUS_M) / 180;
  const metersPerDegLng = metersPerDegLat * Math.cos(refLatRad);

  const ax = 0;
  const ay = 0;
  const bx = (b.lng - a.lng) * metersPerDegLng;
  const by = (b.lat - a.lat) * metersPerDegLat;
  const px = (p.lng - a.lng) * metersPerDegLng;
  const py = (p.lat - a.lat) * metersPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / lenSq));

  const closestPoint: LatLng = {
    lat: a.lat + t * (b.lat - a.lat),
    lng: a.lng + t * (b.lng - a.lng),
  };
  return {
    point: closestPoint,
    t,
    distanceMeters: haversineDistanceMeters(p, closestPoint),
  };
}

/**
 * Build cumulative arc-length distances along a polyline path.
 */
export function buildCumulativeDistances(path: LatLng[]): number[] {
  if (path.length === 0) return [];
  const cum: number[] = [0];
  for (let i = 1; i < path.length; i++) {
    cum.push(cum[i - 1] + haversineDistanceMeters(path[i - 1], path[i]));
  }
  return cum;
}

/**
 * Extract street/road name if present in Google's navigation instruction string.
 */
export function extractRoadName(instruction: string): string | null {
  const clean = instruction.replace(/<[^>]+>/g, "").trim();
  const match = clean.match(/\b(?:onto|on|along|toward|towards)\s+([A-Z0-9][A-Za-z0-9\s.'/-]{2,48})/i);
  if (!match) return null;
  const raw = match[1].split(/[.,;]/)[0]?.trim() ?? "";
  return raw.length >= 2 ? raw : null;
}

/**
 * Match live GPS position against the active route geometry (NOT straight-line only).
 */
export function matchPositionToRoute(
  position: LatLng,
  route: ActiveOutdoorRoute,
  nowMs: number = Date.now()
): RouteMatchResult {
  const path = route.path;
  if (path.length === 0) {
    return {
      closestPoint: position,
      segmentIndex: 0,
      crossTrackDistanceMeters: 0,
      distanceTraveledMeters: 0,
      remainingDistanceMeters: Math.max(0, route.distanceMeters),
      progressRatio: 0,
      currentStepIndex: 0,
      distanceToNextManeuverMeters: route.steps[0]?.distanceMeters ?? route.distanceMeters,
      remainingDurationSeconds: route.durationSeconds,
      etaTimestampMs: nowMs + route.durationSeconds * 1000,
    };
  }

  const cum =
    route.cumulativeMeters.length === path.length
      ? route.cumulativeMeters
      : buildCumulativeDistances(path);
  const geomTotal = cum[cum.length - 1] || route.distanceMeters || 0;
  const displayTotal = route.distanceMeters > 0 ? route.distanceMeters : geomTotal;

  if (path.length === 1) {
    const d = haversineDistanceMeters(position, path[0]);
    return {
      closestPoint: path[0],
      segmentIndex: 0,
      crossTrackDistanceMeters: d,
      distanceTraveledMeters: displayTotal,
      remainingDistanceMeters: 0,
      progressRatio: 1,
      currentStepIndex: Math.max(0, route.steps.length - 1),
      distanceToNextManeuverMeters: 0,
      remainingDurationSeconds: 0,
      etaTimestampMs: nowMs,
    };
  }

  let bestSegIdx = 0;
  let bestPoint = path[0];
  let bestCrossTrack = Infinity;
  let bestTraveledGeom = 0;

  for (let i = 0; i < path.length - 1; i++) {
    const proj = projectPointOntoSegment(position, path[i], path[i + 1]);
    if (proj.distanceMeters < bestCrossTrack) {
      bestCrossTrack = proj.distanceMeters;
      bestPoint = proj.point;
      bestSegIdx = i;
      const segLen = cum[i + 1] - cum[i];
      bestTraveledGeom = cum[i] + proj.t * segLen;
    }
  }

  const ratio = geomTotal > 0 ? Math.max(0, Math.min(1, bestTraveledGeom / geomTotal)) : 0;
  const distanceTraveledMeters = ratio * displayTotal;
  const remainingDistanceMeters = Math.max(0, displayTotal - distanceTraveledMeters);

  // Locate current step along cumulative step distance
  let currentStepIndex = 0;
  if (route.steps.length > 0) {
    currentStepIndex = route.steps.length - 1;
    for (let i = 0; i < route.steps.length; i++) {
      if (distanceTraveledMeters <= route.steps[i].endCumulativeMeters) {
        currentStepIndex = i;
        break;
      }
    }
  }

  const step = route.steps[currentStepIndex];
  const distanceToNextManeuverMeters = step
    ? Math.max(0, step.endCumulativeMeters - distanceTraveledMeters)
    : remainingDistanceMeters;

  // Estimate remaining duration using step-by-step durations along route geometry
  let remainingDurationSeconds = 0;
  if (route.steps.length > 0) {
    const stepLen = step ? Math.max(1, step.endCumulativeMeters - step.startCumulativeMeters) : 1;
    const fracLeft = step
      ? Math.max(0, Math.min(1, distanceToNextManeuverMeters / stepLen))
      : 0;
    remainingDurationSeconds += (step?.durationSeconds ?? 0) * fracLeft;
    for (let i = currentStepIndex + 1; i < route.steps.length; i++) {
      remainingDurationSeconds += route.steps[i].durationSeconds;
    }
  } else if (route.durationSeconds > 0 && displayTotal > 0) {
    remainingDurationSeconds = (1 - ratio) * route.durationSeconds;
  } else {
    remainingDurationSeconds = remainingDistanceMeters / DEFAULT_WALK_SPEED_MPS;
  }

  return {
    closestPoint: bestPoint,
    segmentIndex: bestSegIdx,
    crossTrackDistanceMeters: bestCrossTrack,
    distanceTraveledMeters,
    remainingDistanceMeters,
    progressRatio: ratio,
    currentStepIndex,
    distanceToNextManeuverMeters,
    remainingDurationSeconds,
    etaTimestampMs: nowMs + remainingDurationSeconds * 1000,
  };
}

/**
 * Only treat browser heading as reliable when finite and the user is actually moving.
 */
export function isReliableHeading(
  heading: number | null | undefined,
  speedMps: number | null | undefined
): boolean {
  if (heading === null || heading === undefined || !Number.isFinite(heading)) {
    return false;
  }
  if (heading < 0 || heading > 360) return false;
  if (speedMps !== null && speedMps !== undefined && Number.isFinite(speedMps)) {
    return speedMps >= 0.6;
  }
  return false;
}

/**
 * Arrival detector with accuracy guard to avoid false arrival from wild GPS jumps.
 */
export function isArrivedAtDestination(
  position: LatLng,
  destination: LatLng,
  accuracyMeters: number | null | undefined,
  arrivalRadiusMeters = 18
): boolean {
  if (
    accuracyMeters !== null &&
    accuracyMeters !== undefined &&
    Number.isFinite(accuracyMeters) &&
    accuracyMeters > 60
  ) {
    return false;
  }
  return haversineDistanceMeters(position, destination) <= arrivalRadiusMeters;
}

/**
 * Accuracy-weighted exponential smoother that dampens noisy GPS jitter without
 * hiding real walking movement.
 */
export class GpsSmoother {
  private current: LatLng | null = null;

  reset(): void {
    this.current = null;
  }

  update(raw: LatLng, accuracyMeters?: number | null): LatLng {
    if (!this.current) {
      this.current = { ...raw };
      return { ...this.current };
    }
    const jump = haversineDistanceMeters(this.current, raw);
    const acc =
      accuracyMeters !== null && accuracyMeters !== undefined && Number.isFinite(accuracyMeters)
        ? Math.max(3, accuracyMeters)
        : 12;

    // Large genuine movement jumps faster; tiny jitter inside accuracy radius smooths softly
    let alpha = 0.55;
    if (jump > Math.max(20, acc * 1.5)) {
      alpha = 0.85;
    } else if (jump < acc * 0.6) {
      alpha = 0.25;
    }
    this.current = {
      lat: this.current.lat + alpha * (raw.lat - this.current.lat),
      lng: this.current.lng + alpha * (raw.lng - this.current.lng),
    };
    return { ...this.current };
  }
}

/**
 * Hysteresis + cooldown off-route detector to prevent false rerouting from GPS noise.
 */
export class OffRouteDetector {
  private consecutiveHits = 0;
  private lastRerouteMs: number | null = null;

  constructor(
    private readonly deviationThresholdMeters = 30,
    private readonly requiredConsecutiveHits = 3,
    private readonly maxAccuracyMeters = 35,
    private readonly cooldownMs = 15000
  ) {}

  reset(): void {
    this.consecutiveHits = 0;
  }

  markRerouted(nowMs: number = Date.now()): void {
    this.consecutiveHits = 0;
    this.lastRerouteMs = nowMs;
  }

  evaluate(
    crossTrackDistanceMeters: number,
    accuracyMeters: number | null | undefined,
    nowMs: number = Date.now()
  ): boolean {
    if (
      accuracyMeters !== null &&
      accuracyMeters !== undefined &&
      Number.isFinite(accuracyMeters) &&
      accuracyMeters > this.maxAccuracyMeters
    ) {
      return false;
    }

    if (crossTrackDistanceMeters <= this.deviationThresholdMeters) {
      this.consecutiveHits = 0;
      return false;
    }

    this.consecutiveHits += 1;
    if (this.consecutiveHits < this.requiredConsecutiveHits) {
      return false;
    }
    if (this.lastRerouteMs !== null && nowMs - this.lastRerouteMs < this.cooldownMs) {
      return false;
    }
    return true;
  }
}

function normalizeLatLngLike(val: unknown): LatLng | null {
  if (!val || typeof val !== "object") return null;
  const obj = val as Record<string, unknown>;
  const lat =
    typeof obj.lat === "function"
      ? (obj.lat as () => number)()
      : typeof obj.lat === "number"
      ? obj.lat
      : typeof obj.latitude === "number"
      ? obj.latitude
      : null;
  const lng =
    typeof obj.lng === "function"
      ? (obj.lng as () => number)()
      : typeof obj.lng === "number"
      ? obj.lng
      : typeof obj.longitude === "number"
      ? obj.longitude
      : null;
  if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }
  return { lat, lng };
}

function buildStepsWithCumulative(
  rawSteps: Array<{
    instruction: string;
    maneuver: string | null;
    distanceMeters: number;
    durationSeconds: number;
    startLocation: LatLng | null;
    endLocation: LatLng | null;
  }>
): NormalizedRouteStep[] {
  let cursor = 0;
  return rawSteps.map((s, idx) => {
    const start = cursor;
    const dist = Math.max(0, s.distanceMeters);
    cursor += dist;
    const cleanInstr = s.instruction.replace(/<[^>]+>/g, "").trim() || "Continue walking";
    return {
      index: idx,
      instruction: cleanInstr,
      maneuver: s.maneuver,
      roadName: extractRoadName(cleanInstr),
      distanceMeters: dist,
      durationSeconds: Math.max(0, s.durationSeconds),
      startLocation: s.startLocation,
      endLocation: s.endLocation,
      startCumulativeMeters: start,
      endCumulativeMeters: cursor,
    };
  });
}

/**
 * Normalize a route object returned by Google Maps JavaScript API Route.computeRoutes().
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalizeJsRoute(route: any, index: number): ActiveOutdoorRoute {
  const pathPoints: LatLng[] = [];
  if (Array.isArray(route?.path)) {
    for (const p of route.path) {
      const ll = normalizeLatLngLike(p);
      if (ll) pathPoints.push(ll);
    }
  }

  const rawSteps: Array<{
    instruction: string;
    maneuver: string | null;
    distanceMeters: number;
    durationSeconds: number;
    startLocation: LatLng | null;
    endLocation: LatLng | null;
  }> = [];

  if (Array.isArray(route?.legs)) {
    for (const leg of route.legs) {
      if (!Array.isArray(leg?.steps)) continue;
      for (const st of leg.steps) {
        const instr =
          (typeof st?.instructions === "string" && st.instructions) ||
          (typeof st?.navigationInstruction?.instructions === "string" &&
            st.navigationInstruction.instructions) ||
          "Continue walking";
        const maneuver =
          (typeof st?.maneuver === "string" && st.maneuver) ||
          (typeof st?.navigationInstruction?.maneuver === "string" &&
            st.navigationInstruction.maneuver) ||
          null;
        const dist = Number(st?.distanceMeters ?? 0);
        const durMs = Number(st?.staticDurationMillis ?? st?.durationMillis ?? 0);
        rawSteps.push({
          instruction: instr,
          maneuver,
          distanceMeters: Number.isFinite(dist) ? dist : 0,
          durationSeconds: Number.isFinite(durMs) && durMs > 0 ? durMs / 1000 : dist / DEFAULT_WALK_SPEED_MPS,
          startLocation: normalizeLatLngLike(st?.startLocation?.location ?? st?.startLocation),
          endLocation: normalizeLatLngLike(st?.endLocation?.location ?? st?.endLocation),
        });
        if (pathPoints.length === 0 && Array.isArray(st?.path)) {
          for (const sp of st.path) {
            const ll = normalizeLatLngLike(sp);
            if (ll) pathPoints.push(ll);
          }
        }
      }
    }
  }

  const cum = buildCumulativeDistances(pathPoints);
  const geomDist = cum.length > 0 ? cum[cum.length - 1] : 0;
  const totalDist = Number(route?.distanceMeters ?? 0) || geomDist;
  const totalDurMs = Number(route?.durationMillis ?? 0);
  const totalDurSec =
    Number.isFinite(totalDurMs) && totalDurMs > 0
      ? totalDurMs / 1000
      : rawSteps.reduce((acc, s) => acc + s.durationSeconds, 0) ||
        totalDist / DEFAULT_WALK_SPEED_MPS;

  return {
    index,
    provider: "google_js_routes",
    label:
      (typeof route?.description === "string" && route.description.trim()) ||
      (index === 0 ? "Recommended walking route" : `Alternative route ${index}`),
    distanceMeters: Math.round(totalDist),
    durationSeconds: Math.round(totalDurSec),
    estimatedMinutes: Math.max(1, Math.round(totalDurSec / 60)),
    path: pathPoints,
    cumulativeMeters: cum,
    steps: buildStepsWithCumulative(rawSteps),
  };
}

/**
 * Normalize a route option returned by the backend REST Routes API v2 proxy.
 */
export function normalizeBackendRoute(
  option: OutdoorRouteOption,
  decodedPath: LatLng[]
): ActiveOutdoorRoute {
  const cum = buildCumulativeDistances(decodedPath);
  const rawSteps = option.steps.map((s: OutdoorRouteStep) => ({
    instruction: s.instruction,
    maneuver: s.maneuver ?? null,
    distanceMeters: s.distance_m,
    durationSeconds: s.duration_s > 0 ? s.duration_s : s.distance_m / DEFAULT_WALK_SPEED_MPS,
    startLocation:
      s.start_lat !== null && s.start_lng !== null
        ? { lat: s.start_lat, lng: s.start_lng }
        : null,
    endLocation:
      s.end_lat !== null && s.end_lng !== null
        ? { lat: s.end_lat, lng: s.end_lng }
        : null,
  }));

  return {
    index: option.index,
    provider: "google_routes_v2",
    label: option.label,
    distanceMeters: Math.round(option.distance_m),
    durationSeconds: Math.round(option.duration_seconds),
    estimatedMinutes: Math.max(1, Math.round(option.estimated_minutes)),
    path: decodedPath,
    cumulativeMeters: cum,
    steps: buildStepsWithCumulative(rawSteps),
    encodedPolyline: option.encoded_polyline,
  };
}

export function formatDistanceLabel(meters: number): string {
  const safe = Math.max(0, Math.round(meters));
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(1)} km`;
  }
  return `${safe} m`;
}

export function formatDurationLabel(seconds: number): string {
  const mins = Math.max(1, Math.round(Math.max(0, seconds) / 60));
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hrs} hr ${rem} min` : `${hrs} hr`;
  }
  return `${mins} min`;
}

export function formatEtaClock(etaMs: number): string {
  try {
    return new Date(etaMs).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function loadRecentDestinations(): RecentDestination[] {
  try {
    const raw = localStorage.getItem(RECENT_DEST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_RECENT_DESTINATIONS);
  } catch {
    return [];
  }
}

export function saveRecentDestination(dest: RecentDestination): RecentDestination[] {
  const existing = loadRecentDestinations().filter((d) => d.id !== dest.id);
  const next = [dest, ...existing].slice(0, MAX_RECENT_DESTINATIONS);
  try {
    localStorage.setItem(RECENT_DEST_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}
