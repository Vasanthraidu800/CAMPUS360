import type { ExternalPlaceResult, LatLng } from "../types/navigation";
import { normalizeJsRoute, type ActiveOutdoorRoute } from "./outdoorNavigationEngine";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    google?: any;
    gm_authFailure?: () => void;
    __campus360GoogleMapsInit?: () => void;
  }
}

export interface GoogleMapsLibraries {
  maps: any;
  Map: any;
  AdvancedMarkerElement: any;
  Route: any | null;
  places: any | null;
}

let loadPromise: Promise<any> | null = null;
let libsPromise: Promise<GoogleMapsLibraries> | null = null;
let loadedKey: string | null = null;
let authFailed = false;
const authFailureListeners = new Set<() => void>();

export function onGoogleMapsAuthFailure(listener: () => void): () => void {
  authFailureListeners.add(listener);
  if (authFailed) listener();
  return () => {
    authFailureListeners.delete(listener);
  };
}

/**
 * Load the official Google Maps JavaScript API once per page session.
 * Never injects a script when the browser API key is missing.
 */
export function loadGoogleMapsApi(apiKey: string): Promise<any> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return Promise.reject(new Error("GOOGLE_MAPS_KEY_MISSING"));
  }
  if (authFailed) {
    return Promise.reject(new Error("GOOGLE_MAPS_AUTH_FAILURE"));
  }
  if (window.google?.maps?.importLibrary && loadedKey === trimmed) {
    return Promise.resolve(window.google.maps);
  }
  if (loadPromise && loadedKey === trimmed) {
    return loadPromise;
  }

  loadedKey = trimmed;
  authFailed = false;

  const previousAuthFailure = window.gm_authFailure;
  window.gm_authFailure = () => {
    authFailed = true;
    loadPromise = null;
    libsPromise = null;
    authFailureListeners.forEach((cb) => cb());
    if (typeof previousAuthFailure === "function") previousAuthFailure();
  };

  loadPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-campus360-gmaps="true"]'
    );
    if (existingScript && window.google?.maps?.importLibrary) {
      resolve(window.google.maps);
      return;
    }

    const timeoutId = window.setTimeout(() => {
      loadPromise = null;
      libsPromise = null;
      reject(new Error("GOOGLE_MAPS_LOAD_TIMEOUT"));
    }, 15000);

    window.__campus360GoogleMapsInit = () => {
      window.clearTimeout(timeoutId);
      if (authFailed) {
        reject(new Error("GOOGLE_MAPS_AUTH_FAILURE"));
        return;
      }
      if (window.google?.maps?.importLibrary) {
        resolve(window.google.maps);
      } else {
        loadPromise = null;
        libsPromise = null;
        reject(new Error("GOOGLE_MAPS_LOAD_ERROR"));
      }
    };

    const script = document.createElement("script");
    script.dataset.campus360Gmaps = "true";
    script.async = true;
    script.defer = true;
    const params = new URLSearchParams({
      key: trimmed,
      v: "weekly",
      loading: "async",
      libraries: "places,geometry",
      callback: "__campus360GoogleMapsInit",
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
    script.onerror = () => {
      window.clearTimeout(timeoutId);
      loadPromise = null;
      libsPromise = null;
      script.remove();
      reject(new Error("GOOGLE_MAPS_NETWORK_ERROR"));
    };
    document.head.appendChild(script);
  });

  return loadPromise;
}

/**
 * Dynamically import modern Google Maps libraries:
 * - maps (Map)
 * - marker (AdvancedMarkerElement — no deprecated Marker)
 * - routes (Route.computeRoutes — no deprecated DirectionsService)
 * - places (AutocompleteSuggestion / Place)
 */
export async function loadGoogleMapsLibraries(
  apiKey: string
): Promise<GoogleMapsLibraries> {
  const maps = await loadGoogleMapsApi(apiKey);
  if (libsPromise && loadedKey === apiKey.trim()) {
    return libsPromise;
  }

  libsPromise = (async () => {
    const [mapsLib, markerLib] = await Promise.all([
      maps.importLibrary("maps"),
      maps.importLibrary("marker"),
    ]);

    let routesLib: any = null;
    try {
      routesLib = await maps.importLibrary("routes");
    } catch {
      routesLib = null;
    }

    let placesLib: any = null;
    try {
      placesLib = await maps.importLibrary("places");
    } catch {
      placesLib = null;
    }

    return {
      maps,
      Map: mapsLib.Map,
      AdvancedMarkerElement: markerLib.AdvancedMarkerElement,
      Route: routesLib?.Route ?? null,
      places: placesLib,
    };
  })();

  return libsPromise;
}

/**
 * Compute walking routes using the modern Maps JavaScript Route.computeRoutes() API.
 * Never uses deprecated DirectionsService or DistanceMatrixService.
 */
export async function computeJsWalkingRoutes(
  apiKey: string,
  origin: LatLng,
  destination: LatLng,
  computeAlternatives = true
): Promise<ActiveOutdoorRoute[]> {
  const libs = await loadGoogleMapsLibraries(apiKey);
  if (!libs.Route || typeof libs.Route.computeRoutes !== "function") {
    throw new Error("JS_ROUTES_LIBRARY_UNAVAILABLE");
  }

  const request: Record<string, unknown> = {
    origin: { lat: origin.lat, lng: origin.lng },
    destination: { lat: destination.lat, lng: destination.lng },
    travelMode: "WALKING",
    computeAlternativeRoutes: computeAlternatives,
    fields: [
      "path",
      "distanceMeters",
      "durationMillis",
      "legs",
      "description",
      "routeLabels",
    ],
  };

  const response = await libs.Route.computeRoutes(request);
  const rawRoutes: any[] = response?.routes ?? [];
  if (!Array.isArray(rawRoutes) || rawRoutes.length === 0) {
    throw new Error("NO_WALKING_ROUTE");
  }
  return rawRoutes.map((r, idx) => normalizeJsRoute(r, idx));
}

/**
 * Search external places via modern Places AutocompleteSuggestion API (browser-side).
 * Campus locations remain prioritized separately by the caller.
 */
export async function fetchPlacesAutocomplete(
  apiKey: string,
  query: string,
  biasCenter?: LatLng | null
): Promise<ExternalPlaceResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const libs = await loadGoogleMapsLibraries(apiKey);
  const places = libs.places;
  if (!places?.AutocompleteSuggestion?.fetchAutocompleteSuggestions) {
    return [];
  }

  const request: Record<string, unknown> = {
    input: trimmed,
  };
  if (biasCenter) {
    request.locationBias = {
      center: biasCenter,
      radius: 2500,
    };
  }

  const { suggestions } =
    await places.AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
  if (!Array.isArray(suggestions)) return [];

  const results: ExternalPlaceResult[] = [];
  for (const s of suggestions.slice(0, 5)) {
    const prediction = s?.placePrediction;
    if (!prediction || typeof prediction.toPlace !== "function") continue;
    try {
      const place = prediction.toPlace();
      await place.fetchFields({
        fields: ["id", "displayName", "formattedAddress", "location", "primaryTypeDisplayName"],
      });
      const loc = place.location;
      const lat = typeof loc?.lat === "function" ? loc.lat() : loc?.lat;
      const lng = typeof loc?.lng === "function" ? loc.lng() : loc?.lng;
      if (typeof lat !== "number" || typeof lng !== "number") continue;
      results.push({
        place_id: String(place.id ?? prediction.placeId ?? ""),
        name: String(place.displayName ?? prediction.mainText?.text ?? trimmed),
        formatted_address: place.formattedAddress ? String(place.formattedAddress) : null,
        latitude: lat,
        longitude: lng,
        primary_type: place.primaryTypeDisplayName ? String(place.primaryTypeDisplayName) : null,
        types: [],
      });
    } catch {
      // Skip unresolved place prediction cleanly
    }
  }
  return results;
}

/**
 * Decode an encoded polyline returned by Google Routes API v2 into LatLng points.
 */
export function decodePolyline(encoded: string): LatLng[] {
  if (!encoded) return [];
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const deltaLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    shift = 0;
    result = 0;
    do {
      if (index >= encoded.length) break;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const deltaLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += deltaLng;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

export function formatLocationTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    gate: "Main Gate",
    building: "Building",
    academic_block: "Academic Block",
    admin_block: "Admin Block",
    library: "Library",
    laboratory: "Laboratory",
    classroom: "Classroom",
    office: "Office",
    canteen: "Canteen",
    auditorium: "Auditorium",
    parking: "Parking",
    hostel: "Hostel",
    sports: "Sports Facility",
    facility: "Facility",
    entrance: "Entrance",
  };
  return labels[type] ?? type.replaceAll("_", " ");
}
