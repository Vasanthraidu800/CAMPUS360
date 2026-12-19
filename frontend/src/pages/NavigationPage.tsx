import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Accessibility,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Building2,
  Camera,
  ChevronLeft,
  ChevronRight,
  Footprints,
  Globe,
  History,
  Layers,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Minus,
  Navigation,
  Plus,
  QrCode,
  Search,
  Settings,
  Trash2,
  X,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { ActiveNavigationOverlay } from "../components/navigation/ActiveNavigationOverlay";
import { CampusLocationsManager } from "../components/navigation/CampusLocationsManager";
import { CampusOverviewSvg } from "../components/navigation/CampusOverviewSvg";
import { FloorPlanSvg } from "../components/navigation/FloorPlanSvg";
import { GoogleCampusMap } from "../components/navigation/GoogleCampusMap";
import {
  Badge,
  Button,
  Card,
  Input,
  LanguageSwitcher,
  Spinner,
  useToast,
} from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../services/api";
import type {
  BuildingFloorsResponse,
  BuildingSummary,
  CampusLocation,
  ExternalPlaceResult,
  HybridRouteResponse,
  LatLng,
  MapsConfigResponse,
  NavEdge,
  NavNode,
  QRResolveResponse,
  RouteResponse,
  UnifiedSearchResponse,
} from "../types/navigation";
import {
  computeJsWalkingRoutes,
  decodePolyline,
  fetchPlacesAutocomplete,
  formatLocationTypeLabel,
} from "../utils/googleMapsLoader";
import {
  formatDistanceLabel,
  formatDurationLabel,
  GpsSmoother,
  isArrivedAtDestination,
  isReliableHeading,
  loadRecentDestinations,
  matchPositionToRoute,
  normalizeBackendRoute,
  OffRouteDetector,
  saveRecentDestination,
  type ActiveOutdoorRoute,
  type NavigationSessionState,
  type RecentDestination,
  type RouteMatchResult,
} from "../utils/outdoorNavigationEngine";
import {
  formatStepVoicePrompt,
  VoiceGuidanceController,
} from "../utils/voiceGuidance";

const DEMO_QR_CODES = [
  "QR-ADMIN-ENTRANCE",
  "QR-ACADEMIC-ENTRANCE",
  "QR-LIBRARY",
  "QR-EXAM-CELL",
  "QR-HOSTEL-OFFICE",
] as const;

const SESSION_RECOVERY_KEY = "campus360_active_nav_session";

type LeftTab = "directions" | "buildings";
type MapMode = "google" | "overview" | "floor";

interface NavigationPageProps {
  visitorMode?: boolean;
}

export function NavigationPage({ visitorMode = false }: NavigationPageProps) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();

  const canManageLocations =
    !visitorMode && (user?.role === "management" || user?.role === "admin");
  const apiBase = visitorMode ? "/api/public/navigation" : "/api/navigation";

  // Navigation 9-state lifecycle
  const [sessionState, setSessionState] = useState<NavigationSessionState>("IDLE");
  const [recoveredSession, setRecoveredSession] = useState<{
    destinationName: string;
    destinationId: string;
  } | null>(null);

  // Core data
  const [mapsConfig, setMapsConfig] = useState<MapsConfigResponse | null>(null);
  const [locations, setLocations] = useState<CampusLocation[]>([]);
  const [buildings, setBuildings] = useState<BuildingSummary[]>([]);
  const [floorsByBuilding, setFloorsByBuilding] = useState<
    Record<string, BuildingFloorsResponse>
  >({});
  const [destinations, setDestinations] = useState<NavNode[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Map UI state
  const [mapMode, setMapMode] = useState<MapMode>("overview");
  const [mapType, setMapType] = useState<"roadmap" | "hybrid">("roadmap");
  const [activeBuildingId, setActiveBuildingId] = useState<string>("");
  const [activeFloor, setActiveFloor] = useState<string>("");
  const [managerOpen, setManagerOpen] = useState(false);

  // Search & recent destinations
  const [leftTab, setLeftTab] = useState<LeftTab>("directions");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [includeExternal, setIncludeExternal] = useState(false);
  const [externalResults, setExternalResults] = useState<ExternalPlaceResult[]>([]);
  const [campusSearchResults, setCampusSearchResults] = useState<CampusLocation[]>([]);
  const [externalMessage, setExternalMessage] = useState<string | null>(null);
  const [recentDestinations, setRecentDestinations] = useState<RecentDestination[]>(() =>
    loadRecentDestinations()
  );

  // Origin / Destination
  const [userGps, setUserGps] = useState<LatLng | null>(null);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [userHeading, setUserHeading] = useState<number | null>(null);
  const [userHeadingReliable, setUserHeadingReliable] = useState(false);
  const [useGpsAsOrigin, setUseGpsAsOrigin] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);

  const [sourceId, setSourceId] = useState<string>("");
  const [destinationId, setDestinationId] = useState<string>("");
  const [externalDest, setExternalDest] = useState<ExternalPlaceResult | null>(null);
  const [accessibleOnly, setAccessibleOnly] = useState<boolean>(false);

  // QR
  const [qrOpen, setQrOpen] = useState(false);
  const [qrInput, setQrInput] = useState("");
  const [qrBanner, setQrBanner] = useState<string | null>(null);
  const [qrBusy, setQrBusy] = useState(false);

  // Routing & active outdoor tracking
  const [routing, setRouting] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [hybridResult, setHybridResult] = useState<HybridRouteResponse | null>(null);
  const [outdoorRoutes, setOutdoorRoutes] = useState<ActiveOutdoorRoute[]>([]);
  const [selectedOutdoorIdx, setSelectedOutdoorIdx] = useState(0);
  const [routeMatch, setRouteMatch] = useState<RouteMatchResult | null>(null);
  const [rerouteMessage, setRerouteMessage] = useState<string | null>(null);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [activeStepIdx, setActiveStepIdx] = useState<number | null>(null);
  const [autoRouted, setAutoRouted] = useState(false);
  const [mapModeInitialized, setMapModeInitialized] = useState(false);

  // Refs for cleanup & preventing stale closures inside watchPosition
  const watchIdRef = useRef<number | null>(null);
  const gpsSmootherRef = useRef(new GpsSmoother());
  const offRouteRef = useRef(new OffRouteDetector(30, 3, 35, 15000));
  const voiceRef = useRef(new VoiceGuidanceController());
  const reroutingInFlightRef = useRef(false);
  const activeRouteRef = useRef<ActiveOutdoorRoute | null>(null);
  const destCoordsRef = useRef<LatLng | null>(null);
  const destNameRef = useRef<string>("");
  const sessionStateRef = useRef<NavigationSessionState>("IDLE");

  // SVG zoom/pan
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ dragging: false, startX: 0, startY: 0, originX: 0, originY: 0 });

  const envBrowserKey = (
    (import.meta.env.VITE_GOOGLE_MAPS_BROWSER_API_KEY as string | undefined) || ""
  ).trim();
  const browserApiKey = envBrowserKey || (mapsConfig?.browser_api_key ?? "").trim();

  // Keep refs synced
  useEffect(() => {
    sessionStateRef.current = sessionState;
  }, [sessionState]);

  const activeOutdoorRoute = useMemo(() => {
    return (
      outdoorRoutes.find((r) => r.index === selectedOutdoorIdx) ??
      outdoorRoutes[0] ??
      null
    );
  }, [outdoorRoutes, selectedOutdoorIdx]);

  useEffect(() => {
    activeRouteRef.current = activeOutdoorRoute;
  }, [activeOutdoorRoute]);

  const allNodes = useMemo(() => {
    const map = new Map<string, NavNode>();
    for (const fr of Object.values(floorsByBuilding)) {
      for (const n of fr.nodes) map.set(n.id, n);
    }
    for (const d of destinations) map.set(d.id, d);
    return Array.from(map.values());
  }, [floorsByBuilding, destinations]);

  const nodeMap = useMemo(
    () => new Map(allNodes.map((n) => [n.id, n])),
    [allNodes]
  );

  const locationMap = useMemo(
    () => new Map(locations.map((l) => [l.id, l])),
    [locations]
  );

  const resolvedDestinationName = useMemo(() => {
    if (externalDest) return externalDest.name;
    return (
      locationMap.get(destinationId)?.name ??
      nodeMap.get(destinationId)?.name ??
      hybridResult?.destination_name ??
      ""
    );
  }, [externalDest, locationMap, destinationId, nodeMap, hybridResult?.destination_name]);

  const resolvedDestinationCoords: LatLng | null = useMemo(() => {
    if (externalDest) {
      return { lat: externalDest.latitude, lng: externalDest.longitude };
    }
    if (hybridResult?.outdoor?.destination) {
      return hybridResult.outdoor.destination;
    }
    const loc = locationMap.get(destinationId);
    if (loc && loc.latitude !== null && loc.longitude !== null) {
      return { lat: loc.latitude, lng: loc.longitude };
    }
    if (loc?.building_id) {
      const bLoc = locationMap.get(loc.building_id);
      if (bLoc && bLoc.latitude !== null && bLoc.longitude !== null) {
        return { lat: bLoc.latitude, lng: bLoc.longitude };
      }
    }
    return null;
  }, [externalDest, hybridResult?.outdoor?.destination, locationMap, destinationId]);

  useEffect(() => {
    destCoordsRef.current = resolvedDestinationCoords;
    destNameRef.current = resolvedDestinationName;
  }, [resolvedDestinationCoords, resolvedDestinationName]);

  // Network online/offline listeners
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // Interrupted session notice on browser refresh
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SESSION_RECOVERY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.destinationName && parsed?.destinationId) {
          setRecoveredSession(parsed);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const clearGpsWatcher = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  // Cleanup GPS watcher & speech synthesis on unmount
  useEffect(() => {
    return () => {
      clearGpsWatcher();
      voiceRef.current.cancel();
    };
  }, [clearGpsWatcher]);

  const loadGraphData = useCallback(async () => {
    setInitialLoading(true);
    setLoadError(null);
    try {
      const [cfg, locList, bList, destList] = await Promise.all([
        api.get<MapsConfigResponse>(`${apiBase}/maps-config`, {
          skipAuthRedirect: visitorMode,
        }),
        api.get<CampusLocation[]>(`${apiBase}/locations`, {
          skipAuthRedirect: visitorMode,
        }),
        api.get<BuildingSummary[]>(`${apiBase}/buildings`, {
          skipAuthRedirect: visitorMode,
        }),
        visitorMode
          ? Promise.resolve([] as NavNode[])
          : api.get<NavNode[]>("/api/navigation/destinations"),
      ]);

      const floorResponses = await Promise.all(
        bList.map((b) =>
          api.get<BuildingFloorsResponse>(`${apiBase}/floors/${b.id}`, {
            skipAuthRedirect: visitorMode,
          })
        )
      );

      const floorMap: Record<string, BuildingFloorsResponse> = {};
      const nodePool = new Map<string, NavNode>();
      for (const fr of floorResponses) {
        floorMap[fr.building.id] = fr;
        for (const n of fr.nodes) nodePool.set(n.id, n);
      }
      for (const d of destList) nodePool.set(d.id, d);

      setMapsConfig(cfg);
      setLocations(locList);
      setBuildings(bList);
      setFloorsByBuilding(floorMap);
      setDestinations(
        visitorMode
          ? Array.from(nodePool.values()).filter((n) =>
              locList.some((l) => l.indoor_node_id === n.id)
            )
          : destList
      );

      if (!mapModeInitialized) {
        setMapModeInitialized(true);
        if (envBrowserKey || cfg.browser_maps_configured) {
          setMapMode("google");
        } else {
          setMapMode("overview");
        }
      }

      if (bList.length > 0) {
        setActiveBuildingId((prev) => prev || bList[0].id);
        setActiveFloor((prev) => prev || bList[0].floors[0] || "G1");
      }

      const paramSource = searchParams.get("source");
      const paramDest = searchParams.get("destination");

      const locById = new Map(locList.map((l) => [l.id, l]));
      const defaultSource =
        (paramSource && (locById.has(paramSource) || nodePool.has(paramSource)) && paramSource) ||
        (locById.has(cfg.default_gate_id) && cfg.default_gate_id) ||
        locList.find((l) => l.is_entrance)?.id ||
        locList[0]?.id ||
        Array.from(nodePool.values()).find((n) => n.type === "entrance")?.id ||
        "";

      const defaultDest =
        (paramDest && (locById.has(paramDest) || nodePool.has(paramDest)) && paramDest) ||
        locList.find((l) => l.id === "academic-room-302")?.id ||
        locList.find((l) => l.id === "central-library-201")?.id ||
        locList.find((l) => l.id !== defaultSource && l.indoor_node_id)?.id ||
        locList.find((l) => l.id !== defaultSource)?.id ||
        "";

      setSourceId((prev) => prev || defaultSource);
      setDestinationId((prev) => prev || defaultDest);
    } catch (err) {
      setLoadError(
        err instanceof ApiError ? err.detail : t("navigation.loadError")
      );
      setSessionState("ERROR");
    } finally {
      setInitialLoading(false);
    }
  }, [apiBase, visitorMode, envBrowserKey, searchParams, t, mapModeInitialized]);

  useEffect(() => {
    void loadGraphData();
  }, [loadGraphData]);

  const startingCandidates = useMemo(() => {
    const entrances = locations.filter(
      (l) =>
        l.is_entrance ||
        l.location_type === "gate" ||
        l.location_type === "admin_block" ||
        l.location_type === "academic_block" ||
        l.location_type === "parking" ||
        l.location_type === "office"
    );
    return (entrances.length > 0 ? entrances : locations)
      .slice()
      .sort((a, b) => {
        if (a.location_type === "gate") return -1;
        if (b.location_type === "gate") return 1;
        return a.name.localeCompare(b.name);
      });
  }, [locations]);

  // Debounced unified search: campus locations FIRST, then modern Places autocomplete
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setCampusSearchResults([]);
      setExternalResults([]);
      setExternalMessage(null);
      return;
    }

    const timer = window.setTimeout(async () => {
      setSearchLoading(true);
      try {
        const res = await api.get<UnifiedSearchResponse>(
          `${apiBase}/search?q=${encodeURIComponent(q)}${
            includeExternal && !visitorMode && !browserApiKey ? "&include_external=true" : ""
          }`,
          { skipAuthRedirect: visitorMode }
        );
        setCampusSearchResults(res.campus_locations);

        if (includeExternal && !visitorMode) {
          if (browserApiKey) {
            try {
              const ext = await fetchPlacesAutocomplete(
                browserApiKey,
                q,
                userGps ?? mapsConfig?.campus_center ?? null
              );
              setExternalResults(ext);
              setExternalMessage(null);
            } catch {
              setExternalResults([]);
              setExternalMessage("Google Places autocomplete unavailable.");
            }
          } else {
            setExternalResults(res.external_places);
            setExternalMessage(
              res.external_status === "missing_api_key" || res.external_status === "error"
                ? res.external_message
                : null
            );
          }
        } else {
          setExternalResults([]);
          setExternalMessage(null);
        }
      } catch {
        const needle = q.toLowerCase();
        setCampusSearchResults(
          locations.filter(
            (l) =>
              l.name.toLowerCase().includes(needle) ||
              (l.building_name ?? "").toLowerCase().includes(needle) ||
              (l.room_number ?? "").toLowerCase().includes(needle) ||
              l.location_type.toLowerCase().includes(needle)
          )
        );
        setExternalResults([]);
      } finally {
        setSearchLoading(false);
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [searchQuery, includeExternal, visitorMode, browserApiKey, apiBase, locations, userGps, mapsConfig?.campus_center]);

  const indoorRoute: RouteResponse | null = useMemo(() => {
    if (!hybridResult?.indoor) return null;
    return {
      path: hybridResult.indoor.path,
      steps: hybridResult.indoor.steps,
      total_distance_m: hybridResult.indoor.total_distance_m,
      estimated_minutes: hybridResult.indoor.estimated_minutes,
      accessible: hybridResult.indoor.accessible,
      buildings_crossed: hybridResult.indoor.buildings_crossed,
    };
  }, [hybridResult]);

  const routeFloorKeys = useMemo(() => {
    const set = new Set<string>();
    if (!indoorRoute) return set;
    for (const nid of indoorRoute.path) {
      const n = nodeMap.get(nid);
      if (n) set.add(`${n.building}::${n.floor}`);
    }
    return set;
  }, [indoorRoute, nodeMap]);

  // Compute outdoor routes via modern Google Maps JS Route.computeRoutes() first,
  // with clean fallback to backend REST Routes API v2 if server key is configured.
  const fetchOutdoorRoutesWithFallback = useCallback(
    async (origin: LatLng, destination: LatLng): Promise<ActiveOutdoorRoute[]> => {
      if (browserApiKey) {
        try {
          return await computeJsWalkingRoutes(browserApiKey, origin, destination, true);
        } catch {
          // Fall through cleanly to backend Routes API v2 proxy if available
        }
      }
      if (mapsConfig?.server_routes_configured) {
        const res = await api.post<HybridRouteResponse["outdoor"]>(
          `${apiBase}/outdoor-route`,
          {
            origin_lat: origin.lat,
            origin_lng: origin.lng,
            destination_lat: destination.lat,
            destination_lng: destination.lng,
            compute_alternatives: true,
          },
          { skipAuthRedirect: visitorMode }
        );
        if (res?.status === "ready" && res.primary_route) {
          return [res.primary_route, ...res.alternative_routes].map((opt) =>
            normalizeBackendRoute(opt, decodePolyline(opt.encoded_polyline))
          );
        }
      }
      return [];
    },
    [browserApiKey, mapsConfig?.server_routes_configured, apiBase, visitorMode]
  );

  const computeRoute = useCallback(
    async (opts?: {
      src?: string;
      dst?: string;
      extDst?: ExternalPlaceResult | null;
      gps?: LatLng | null;
      useGps?: boolean;
      acc?: boolean;
      switchToFloor?: boolean;
    }) => {
      const s = opts?.src ?? sourceId;
      const d = opts?.extDst ? "" : opts?.dst ?? destinationId;
      const ext = opts?.extDst !== undefined ? opts.extDst : externalDest;
      const acc = opts?.acc ?? accessibleOnly;
      const gpsActive = opts?.useGps !== undefined ? opts.useGps : useGpsAsOrigin;
      const gpsCoords = opts?.gps !== undefined ? opts.gps : userGps;

      if (!d && !ext) return;
      if (!gpsActive && !s && !nodeMap.has(s)) return;

      setRouting(true);
      setRouteError(null);
      setSessionState("ROUTE_LOADING");
      setSelectedOutdoorIdx(0);
      setOutdoorRoutes([]);

      try {
        const body: Record<string, unknown> = {
          accessible: acc,
          compute_alternatives: true,
        };

        if (gpsActive && gpsCoords) {
          body.origin_lat = gpsCoords.lat;
          body.origin_lng = gpsCoords.lng;
        } else if (locationMap.has(s)) {
          body.source_location_id = s;
        } else if (nodeMap.has(s)) {
          body.source_node_id = s;
        }

        if (ext) {
          body.destination_lat = ext.latitude;
          body.destination_lng = ext.longitude;
          body.destination_label = ext.name;
        } else if (locationMap.has(d)) {
          body.destination_location_id = d;
        } else if (nodeMap.has(d)) {
          body.destination_node_id = d;
        }

        const res = await api.post<HybridRouteResponse>(
          `${apiBase}/hybrid-route`,
          body,
          { skipAuthRedirect: visitorMode }
        );

        if (res.indoor?.accessible) {
          const hasStairsNode = res.indoor.path.some(
            (nid) => nodeMap.get(nid)?.type === "stairs"
          );
          const hasStairsStep = res.indoor.steps.some(
            (st) => st.floor_change && st.instruction.toLowerCase().includes("stairs")
          );
          if (hasStairsNode || hasStairsStep) {
            setHybridResult(null);
            setRouteError(t("navigation.accessibleViolation"));
            setSessionState("ERROR");
            return;
          }
        }

        setHybridResult(res);

        // Build unified ActiveOutdoorRoute[] — prefer modern JS Route.computeRoutes()
        const originCoords: LatLng | null =
          gpsActive && gpsCoords
            ? gpsCoords
            : res.outdoor?.origin
            ? res.outdoor.origin
            : (() => {
                const srcLoc = locationMap.get(s);
                return srcLoc && srcLoc.latitude !== null && srcLoc.longitude !== null
                  ? { lat: srcLoc.latitude, lng: srcLoc.longitude }
                  : null;
              })();

        const targetCoords: LatLng | null =
          ext
            ? { lat: ext.latitude, lng: ext.longitude }
            : res.outdoor?.destination
            ? res.outdoor.destination
            : (() => {
                const dLoc = res.destination_location;
                if (dLoc && dLoc.latitude !== null && dLoc.longitude !== null) {
                  return { lat: dLoc.latitude, lng: dLoc.longitude };
                }
                const eLat = res.transition?.latitude;
                const eLng = res.transition?.longitude;
                if (eLat !== null && eLat !== undefined && eLng !== null && eLng !== undefined) {
                  return { lat: eLat, lng: eLng };
                }
                return null;
              })();

        let normalizedRoutes: ActiveOutdoorRoute[] = [];
        if (originCoords && targetCoords && res.mode !== "indoor_only") {
          if (browserApiKey) {
            try {
              normalizedRoutes = await computeJsWalkingRoutes(
                browserApiKey,
                originCoords,
                targetCoords,
                true
              );
            } catch {
              // Fall back to backend REST route if returned
            }
          }
          if (
            normalizedRoutes.length === 0 &&
            res.outdoor?.status === "ready" &&
            res.outdoor.primary_route
          ) {
            normalizedRoutes = [
              res.outdoor.primary_route,
              ...res.outdoor.alternative_routes,
            ].map((opt) =>
              normalizeBackendRoute(opt, decodePolyline(opt.encoded_polyline))
            );
          }
        }

        setOutdoorRoutes(normalizedRoutes);
        setSessionState(
          normalizedRoutes.length > 0 || res.indoor ? "ROUTE_READY" : "DESTINATION_SELECTED"
        );

        if (opts?.switchToFloor && res.indoor && res.indoor.path.length > 0) {
          const firstNode = nodeMap.get(res.indoor.path[0]);
          if (firstNode) {
            const b = buildings.find((item) => item.name === firstNode.building);
            if (b) {
              setActiveBuildingId(b.id);
              setActiveFloor(firstNode.floor);
              setMapMode("floor");
            }
          }
        }
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.detail : t("navigation.routeError");
        setRouteError(msg);
        setSessionState("ERROR");
        showToast(msg, "error");
      } finally {
        setRouting(false);
      }
    },
    [
      sourceId,
      destinationId,
      externalDest,
      accessibleOnly,
      useGpsAsOrigin,
      userGps,
      locationMap,
      nodeMap,
      buildings,
      apiBase,
      visitorMode,
      browserApiKey,
      t,
      showToast,
    ]
  );

  // Automatic initial route preview once graph loads
  useEffect(() => {
    if (!autoRouted && !initialLoading && (destinationId || externalDest) && sourceId) {
      setAutoRouted(true);
      const deepLink = Boolean(searchParams.get("destination"));
      void computeRoute({ switchToFloor: deepLink });
    }
  }, [
    autoRouted,
    initialLoading,
    sourceId,
    destinationId,
    externalDest,
    searchParams,
    computeRoute,
  ]);

  // Automatic off-route recalculation using live GPS position
  const triggerReroute = useCallback(
    async (livePos: LatLng) => {
      const destCoords = destCoordsRef.current;
      if (!destCoords || reroutingInFlightRef.current) return;
      reroutingInFlightRef.current = true;
      setSessionState("REROUTING");
      setRerouteMessage(null);
      voiceRef.current.announce(
        `rerouting-${Date.now()}`,
        "Off route. Recalculating walking route.",
        i18n.language,
        true
      );
      try {
        const recalculated = await fetchOutdoorRoutesWithFallback(livePos, destCoords);
        if (recalculated.length > 0) {
          setOutdoorRoutes(recalculated);
          setSelectedOutdoorIdx(0);
          activeRouteRef.current = recalculated[0];
          offRouteRef.current.markRerouted(Date.now());
          voiceRef.current.reset();
          const firstStep = recalculated[0].steps[0];
          if (firstStep) {
            voiceRef.current.announce(
              "rerouted-0",
              formatStepVoicePrompt(firstStep.instruction, firstStep.distanceMeters, false),
              i18n.language,
              true
            );
          }
          setRouteMatch(matchPositionToRoute(livePos, recalculated[0], Date.now()));
          setSessionState("NAVIGATING");
        } else {
          setRerouteMessage("Could not recalculate route; keeping previous route.");
          setSessionState("NAVIGATING");
        }
      } catch {
        setRerouteMessage("Rerouting failed; keeping last valid route.");
        setSessionState("NAVIGATING");
      } finally {
        reroutingInFlightRef.current = false;
      }
    },
    [fetchOutdoorRoutesWithFallback, i18n.language]
  );

  // Start real live GPS watchPosition() tracking
  const startGpsWatch = useCallback(() => {
    clearGpsWatcher();
    setGpsError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsError(t("navigation.gpsUnsupported"));
      return;
    }

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const raw: LatLng = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        const acc = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null;
        const smoothed = gpsSmootherRef.current.update(raw, acc);
        const reliable = isReliableHeading(pos.coords.heading, pos.coords.speed);

        setUserGps(smoothed);
        setGpsAccuracy(acc);
        setGpsError(null);
        setUserHeading(reliable ? pos.coords.heading : null);
        setUserHeadingReliable(reliable);

        const active = activeRouteRef.current;
        const dest = destCoordsRef.current;

        // Arrival detection (accuracy-guarded)
        if (
          dest &&
          (sessionStateRef.current === "NAVIGATING" ||
            sessionStateRef.current === "REROUTING") &&
          isArrivedAtDestination(smoothed, dest, acc, 18)
        ) {
          setSessionState("ARRIVED");
          clearGpsWatcher();
          try {
            sessionStorage.removeItem(SESSION_RECOVERY_KEY);
          } catch {
            // ignore
          }
          voiceRef.current.announce(
            "arrived",
            `You have arrived at ${destNameRef.current || "your destination"}.`,
            i18n.language,
            true
          );
          return;
        }

        if (!active) return;

        // Route progress along actual route geometry
        const matched = matchPositionToRoute(smoothed, active, Date.now());
        setRouteMatch(matched);

        // Voice announcements for step start & approaching turn
        const currentStep = active.steps[matched.currentStepIndex];
        if (currentStep) {
          voiceRef.current.announce(
            `step-start-${currentStep.index}`,
            formatStepVoicePrompt(currentStep.instruction, currentStep.distanceMeters, false),
            i18n.language,
            false
          );
          if (
            matched.distanceToNextManeuverMeters <= 35 &&
            matched.distanceToNextManeuverMeters >= 8
          ) {
            const nextStep = active.steps[matched.currentStepIndex + 1];
            if (nextStep) {
              voiceRef.current.announce(
                `step-approach-${nextStep.index}`,
                formatStepVoicePrompt(
                  nextStep.instruction,
                  matched.distanceToNextManeuverMeters,
                  true
                ),
                i18n.language,
                false
              );
            }
          }
        }

        // Hysteresis + cooldown off-route detection
        if (
          sessionStateRef.current === "NAVIGATING" &&
          offRouteRef.current.evaluate(matched.crossTrackDistanceMeters, acc, Date.now())
        ) {
          void triggerReroute(smoothed);
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError(t("navigation.gpsDenied"));
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGpsError(t("navigation.gpsUnavailable"));
        } else {
          setGpsError("GPS signal timed out. Waiting for location fix...");
        }
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 12000 }
    );
  }, [clearGpsWatcher, i18n.language, t, triggerReroute]);

  const stopNavigation = useCallback(() => {
    clearGpsWatcher();
    voiceRef.current.reset();
    gpsSmootherRef.current.reset();
    offRouteRef.current.reset();
    setRouteMatch(null);
    setRerouteMessage(null);
    setGpsError(null);
    setSessionState(outdoorRoutes.length > 0 || hybridResult?.indoor ? "STOPPED" : "IDLE");
    try {
      sessionStorage.removeItem(SESSION_RECOVERY_KEY);
    } catch {
      // ignore
    }
  }, [clearGpsWatcher, outdoorRoutes.length, hybridResult?.indoor]);

  const handleStartNavigation = () => {
    // If real outdoor route is ready, launch dedicated full-screen Google Maps active navigation!
    if (activeOutdoorRoute && activeOutdoorRoute.path.length >= 2) {
      voiceRef.current.reset();
      gpsSmootherRef.current.reset();
      offRouteRef.current.reset();
      setRerouteMessage(null);
      setSessionState("NAVIGATING");
      setRecoveredSession(null);

      try {
        sessionStorage.setItem(
          SESSION_RECOVERY_KEY,
          JSON.stringify({
            destinationName: resolvedDestinationName,
            destinationId: externalDest ? "" : destinationId,
          })
        );
      } catch {
        // ignore
      }

      if (activeOutdoorRoute.steps[0]) {
        voiceRef.current.announce(
          "step-start-0",
          formatStepVoicePrompt(
            activeOutdoorRoute.steps[0].instruction,
            activeOutdoorRoute.steps[0].distanceMeters,
            false
          ),
          i18n.language,
          true
        );
      }

      startGpsWatch();
      return;
    }

    // If only indoor route is available (no real GPS coordinates or API keys configured)
    if (hybridResult?.indoor) {
      setActiveStepIdx(hybridResult.indoor.steps.length > 0 ? 0 : null);
      const firstNode = nodeMap.get(hybridResult.indoor.path[0]);
      if (firstNode) {
        const b = buildings.find((item) => item.name === firstNode.building);
        if (b) {
          setActiveBuildingId(b.id);
          setActiveFloor(firstNode.floor);
          setMapMode("floor");
        }
      }
      if (hybridResult.mode !== "indoor_only") {
        showToast(
          "Outdoor live navigation requires Google Maps API key and real campus GPS coordinates. Opened indoor floor route.",
          "info"
        );
      }
      return;
    }

    showToast(
      "Outdoor route unavailable. Configure Google Maps API keys and real campus coordinates first.",
      "error"
    );
  };

  // Explicit single-shot GPS origin button (NEVER auto-requested on page load)
  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      const msg = t("navigation.gpsUnsupported");
      setGpsStatus(msg);
      showToast(msg, "info");
      return;
    }
    setGpsBusy(true);
    setGpsStatus(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: LatLng = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setUserGps(coords);
        setGpsAccuracy(pos.coords.accuracy ?? null);
        setUseGpsAsOrigin(true);
        setGpsBusy(false);
        setGpsStatus(
          t("navigation.gpsAcquired", {
            lat: coords.lat.toFixed(5),
            lng: coords.lng.toFixed(5),
          })
        );
        showToast(t("navigation.gpsSuccessToast"), "success");
        if (destinationId || externalDest) {
          void computeRoute({ gps: coords, useGps: true });
        }
      },
      (err) => {
        setGpsBusy(false);
        setUseGpsAsOrigin(false);
        const msg =
          err.code === err.PERMISSION_DENIED
            ? t("navigation.gpsDenied")
            : t("navigation.gpsUnavailable");
        setGpsStatus(msg);
        showToast(msg, "error");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  const handleToggleVoice = () => {
    const next = !voiceMuted;
    setVoiceMuted(next);
    voiceRef.current.setMuted(next);
  };

  const handleClearRoute = () => {
    stopNavigation();
    setHybridResult(null);
    setOutdoorRoutes([]);
    setExternalDest(null);
    setRouteError(null);
    setActiveStepIdx(null);
    setSessionState("IDLE");
  };

  const recordRecent = (dest: RecentDestination) => {
    setRecentDestinations(saveRecentDestination(dest));
  };

  const handleBuildingSelect = (building: BuildingSummary, openFloor = true) => {
    setActiveBuildingId(building.id);
    if (!building.floors.includes(activeFloor)) {
      setActiveFloor(building.floors[0] ?? "G1");
    }
    if (openFloor) setMapMode("floor");
  };

  const handleCenterMap = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleZoomIn = () => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(2))));
  const handleZoomOut = () => setZoom((z) => Math.max(0.8, Number((z - 0.2).toFixed(2))));

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (mapMode === "google") return;
    if ((e.target as HTMLElement).closest("button, select, input, a")) return;
    dragRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.dragging) return;
    setPan({
      x: dragRef.current.originX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.originY + (e.clientY - dragRef.current.startY),
    });
  };

  const handlePointerUp = () => {
    dragRef.current.dragging = false;
  };

  const applyQrCode = async (rawCode: string) => {
    if (visitorMode) {
      showToast("QR anchoring is available after signing in.", "info");
      return;
    }
    const code = rawCode.trim().toUpperCase();
    if (!code || qrBusy) return;
    setQrBusy(true);
    try {
      const res = await api.get<QRResolveResponse>(
        `/api/navigation/qr/${encodeURIComponent(code)}`
      );
      setUseGpsAsOrigin(false);
      setSourceId(res.node.id);
      const msg = t("navigation.qrResolved", {
        name: res.node.name,
        building: res.building,
        floor: res.floor,
      });
      setQrBanner(msg);
      showToast(msg, "success");

      const matchingBuilding = buildings.find((b) => b.name === res.building);
      if (matchingBuilding) {
        setActiveBuildingId(matchingBuilding.id);
        setActiveFloor(res.floor);
      }
      if (destinationId) {
        void computeRoute({ src: res.node.id, dst: destinationId, useGps: false });
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.detail : t("navigation.loadError");
      showToast(msg, "error");
    } finally {
      setQrBusy(false);
    }
  };

  const handleQrSubmit = (e: FormEvent) => {
    e.preventDefault();
    void applyQrCode(qrInput);
  };

  const handleNativeQrScan = async () => {
    const win = window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => {
        detect: (source: ImageBitmapSource) => Promise<{ rawValue: string }[]>;
      };
    };
    if (!win.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
      showToast(t("navigation.qrScanUnsupported"), "info");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      const video = document.createElement("video");
      video.srcObject = stream;
      await video.play();
      const detector = new win.BarcodeDetector({ formats: ["qr_code"] });
      const codes = await detector.detect(video);
      stream.getTracks().forEach((tr) => tr.stop());
      if (codes.length > 0 && codes[0].rawValue) {
        setQrInput(codes[0].rawValue);
        await applyQrCode(codes[0].rawValue);
      } else {
        showToast(t("navigation.qrScanFailed"), "error");
      }
    } catch {
      showToast(t("navigation.qrScanUnsupported"), "info");
    }
  };

  const handleSelectIndoorStep = (idx: number) => {
    if (!indoorRoute) return;
    const step = indoorRoute.steps[idx];
    if (!step) return;
    setActiveStepIdx(idx);
    const targetNode = nodeMap.get(step.to) ?? nodeMap.get(step.from);
    if (targetNode) {
      const b = buildings.find((item) => item.name === targetNode.building);
      if (b) {
        setActiveBuildingId(b.id);
        setActiveFloor(targetNode.floor);
        setMapMode("floor");
      }
    }
  };

  const handleFloorNodeClick = (nodeId: string) => {
    setExternalDest(null);
    setDestinationId(nodeId);
    setActiveStepIdx(null);
    const node = nodeMap.get(nodeId);
    if (node) {
      recordRecent({
        id: nodeId,
        name: node.name,
        subtitle: `${node.building} · ${node.floor}`,
        kind: "campus",
        timestamp: Date.now(),
      });
    }
    if (nodeId !== sourceId) {
      void computeRoute({ src: sourceId, dst: nodeId, extDst: null });
    }
  };

  const handleSelectCampusFromSearch = (loc: CampusLocation) => {
    setExternalDest(null);
    setDestinationId(loc.id);
    setSearchQuery("");
    setSearchFocused(false);
    setLeftTab("directions");
    setActiveStepIdx(null);
    recordRecent({
      id: loc.id,
      name: loc.name,
      subtitle: [loc.building_name, loc.floor_number ? `Floor ${loc.floor_number}` : null]
        .filter(Boolean)
        .join(" · "),
      kind: "campus",
      lat: loc.latitude,
      lng: loc.longitude,
      timestamp: Date.now(),
    });
    if (loc.building_name) {
      const b = buildings.find((item) => item.name === loc.building_name);
      if (b) {
        setActiveBuildingId(b.id);
        setActiveFloor(loc.floor_number || b.floors[0] || "G1");
      }
    }
    void computeRoute({ dst: loc.id, extDst: null });
  };

  const handleSelectExternalFromSearch = (place: ExternalPlaceResult) => {
    setExternalDest(place);
    setSearchQuery("");
    setSearchFocused(false);
    setLeftTab("directions");
    setActiveStepIdx(null);
    setMapMode("google");
    recordRecent({
      id: `ext:${place.place_id}`,
      name: place.name,
      subtitle: place.formatted_address ?? undefined,
      kind: "external",
      lat: place.latitude,
      lng: place.longitude,
      timestamp: Date.now(),
    });
    void computeRoute({ extDst: place });
  };

  const handleModeToggle = (mode: "walking" | "stepfree") => {
    const nextAccessible = mode === "stepfree";
    setAccessibleOnly(nextAccessible);
    setLeftTab("directions");
    setActiveStepIdx(null);
    if (destinationId || externalDest) {
      void computeRoute({ acc: nextAccessible });
    }
  };

  const handleSwitchToTransitionFloor = () => {
    const targetNodeId =
      hybridResult?.transition?.entrance_node_id ||
      hybridResult?.indoor?.source_node_id;
    const node = targetNodeId ? nodeMap.get(targetNodeId) : undefined;
    if (node) {
      const b = buildings.find((item) => item.name === node.building);
      if (b) {
        setActiveBuildingId(b.id);
        setActiveFloor(node.floor);
      }
    }
    setMapMode("floor");
  };

  const activeBuilding = buildings.find((b) => b.id === activeBuildingId);
  const activeBuildingData = floorsByBuilding[activeBuildingId];
  const activeNodes: NavNode[] = activeBuildingData?.nodes ?? [];
  const activeEdges: NavEdge[] = activeBuildingData?.edges ?? [];
  const highlightedNodeId =
    activeStepIdx !== null && indoorRoute?.steps[activeStepIdx]
      ? indoorRoute.steps[activeStepIdx].to
      : null;

  const isOverlayOpen =
    sessionState === "NAVIGATING" ||
    sessionState === "REROUTING" ||
    sessionState === "ARRIVED";

  const sourceNodeIdForSvg =
    hybridResult?.indoor?.source_node_id ??
    locationMap.get(sourceId)?.indoor_node_id ??
    sourceId;
  const destNodeIdForSvg =
    hybridResult?.indoor?.destination_node_id ??
    locationMap.get(destinationId)?.indoor_node_id ??
    destinationId;

  const modeBadgeLabel =
    hybridResult?.mode === "hybrid"
      ? t("navigation.modeHybrid")
      : hybridResult?.mode === "outdoor_only"
      ? t("navigation.modeOutdoor")
      : t("navigation.modeIndoor");

  const modeBadgeTone =
    hybridResult?.mode === "hybrid"
      ? "amber"
      : hybridResult?.mode === "outdoor_only"
      ? "info"
      : "lavender";

  const content = (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[26px] sm:text-[32px] font-bold tracking-tight text-[#0B1F3A] leading-tight">
              {visitorMode ? t("navigation.visitorTitle") : t("nav.navigation")}
            </h2>
            {hybridResult && <Badge tone={modeBadgeTone}>{modeBadgeLabel}</Badge>}
            <Badge tone="neutral">{sessionState}</Badge>
          </div>
          <p className="mt-1 text-sm text-[#64748B]">
            {visitorMode
              ? t("navigation.visitorSubtitle")
              : t("routes.navigation.subtitle")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mapsConfig && mapsConfig.missing_coordinates_count > 0 && (
            <Badge tone="orange">
              {t("navigation.missingCoordsChip", {
                count: mapsConfig.missing_coordinates_count,
              })}
            </Badge>
          )}
          {canManageLocations && (
            <Button
              variant="ghost"
              className="px-3 py-2 text-xs"
              onClick={() => setManagerOpen(true)}
            >
              <Settings className="h-3.5 w-3.5 text-[#1D4ED8]" />
              <span>{t("navigation.manageLocationsBtn")}</span>
            </Button>
          )}
          {mapMode !== "google" && (
            <button
              type="button"
              onClick={handleCenterMap}
              className="inline-flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] shadow-[0_1px_2px_rgba(11,31,58,0.04)] transition-colors hover:border-[#93C5FD] hover:bg-[#F8FAFC] cursor-pointer"
            >
              <Navigation className="h-3.5 w-3.5 text-[#1D4ED8]" />
              <span>{t("navigation.centerMap")}</span>
            </button>
          )}
        </div>
      </div>

      {/* Interrupted Session Recovery Banner */}
      {recoveredSession && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3 text-xs text-[#0B1F3A]">
          <span>
            Previous navigation session to{" "}
            <strong>{recoveredSession.destinationName}</strong> was interrupted.
          </span>
          <div className="flex items-center gap-2">
            {recoveredSession.destinationId && (
              <Button
                variant="primary"
                className="px-3 py-1.5 text-xs"
                onClick={() => {
                  const target = recoveredSession.destinationId;
                  setRecoveredSession(null);
                  try {
                    sessionStorage.removeItem(SESSION_RECOVERY_KEY);
                  } catch {
                    // ignore
                  }
                  setDestinationId(target);
                  void computeRoute({ dst: target });
                }}
              >
                Reload route
              </Button>
            )}
            <button
              type="button"
              onClick={() => {
                setRecoveredSession(null);
                try {
                  sessionStorage.removeItem(SESSION_RECOVERY_KEY);
                } catch {
                  // ignore
                }
              }}
              className="text-xs font-semibold text-[#475569] hover:text-[#0B1F3A] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {initialLoading && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
          <Card className="h-[520px] animate-pulse bg-[#EEF2F6]">
            <div className="h-full w-full rounded-xl bg-[#EEF2F6]" />
          </Card>
          <Card className="h-[520px] animate-pulse bg-[#E6F5EC]">
            <div className="h-full w-full rounded-xl bg-[#E6F5EC]" />
          </Card>
        </div>
      )}

      {!initialLoading && loadError && (
        <Card className="flex flex-col items-start gap-3 border-[#DC2626]/40 bg-[#FEF2F2]">
          <p className="text-sm font-medium text-[#991B1B]">{loadError}</p>
          <Button variant="ghost" onClick={() => void loadGraphData()}>
            {t("common.retry")}
          </Button>
        </Card>
      )}

      {!initialLoading && !loadError && (
        <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
          {/* LEFT CONTROL & ROUTE SETUP PANEL */}
          <aside className="flex flex-col gap-4 rounded-[20px] border border-[#E2E8F0] bg-white p-5 shadow-[0_2px_12px_rgba(11,31,58,0.04)]">
            {/* Unified Search + Autocomplete */}
            <div className="relative space-y-1.5">
              <div className="flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 focus-within:border-[#93C5FD] focus-within:ring-2 focus-within:ring-[#1D4ED8]/20">
                <Search className="h-4 w-4 shrink-0 text-[#64748B]" />
                <input
                  type="search"
                  aria-label={t("navigation.destinationSearchPlaceholder")}
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t("navigation.unifiedSearchPlaceholder")}
                  className="w-full bg-transparent text-xs sm:text-sm text-[#0B1F3A] placeholder:text-[#64748B] focus:outline-none"
                />
                {!visitorMode && (
                  <button
                    type="button"
                    title={t("navigation.qrTitle")}
                    aria-label={t("navigation.qrTitle")}
                    onClick={() => {
                      setQrOpen((v) => !v);
                      setLeftTab("buildings");
                    }}
                    className={`rounded-lg p-1 transition-colors cursor-pointer ${
                      qrOpen || leftTab === "buildings"
                        ? "bg-[#EFF6FF] text-[#1D4ED8]"
                        : "text-[#64748B] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
                    }`}
                  >
                    <QrCode className="h-4 w-4" />
                  </button>
                )}
              </div>

              {!visitorMode && (
                <label className="flex items-center gap-1.5 text-[11px] text-[#64748B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeExternal}
                    onChange={(e) => setIncludeExternal(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#1D4ED8]"
                  />
                  <span>{t("navigation.includeExternalPlaces")}</span>
                </label>
              )}

              {searchFocused && searchQuery.trim() && (
                <div className="absolute left-0 right-0 top-[46px] z-30 max-h-72 overflow-y-auto rounded-xl border border-[#E2E8F0] bg-white shadow-[0_12px_28px_rgba(11,31,58,0.14)]">
                  {searchLoading && (
                    <div className="flex items-center gap-2 px-3.5 py-2.5 text-xs text-[#64748B]">
                      <Spinner size="sm" />
                      <span>Searching campus...</span>
                    </div>
                  )}

                  {!searchLoading &&
                    campusSearchResults.length === 0 &&
                    externalResults.length === 0 && (
                      <p className="px-3.5 py-3 text-xs text-[#64748B]">
                        {externalMessage || t("services.emptyTitle")}
                      </p>
                    )}

                  {campusSearchResults.length > 0 && (
                    <div>
                      <p className="bg-[#F8FAFC] px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.06em] text-[#64748B]">
                        Campus Locations ({campusSearchResults.length})
                      </p>
                      {campusSearchResults.slice(0, 8).map((loc) => (
                        <button
                          key={loc.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectCampusFromSearch(loc);
                          }}
                          className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs transition-colors hover:bg-[#EFF6FF] cursor-pointer"
                        >
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold text-[#0B1F3A]">
                              {loc.name}
                            </span>
                            <span className="block truncate text-[11px] text-[#64748B]">
                              {formatLocationTypeLabel(loc.location_type)}
                              {loc.building_name ? ` · ${loc.building_name}` : ""}
                              {loc.floor_number ? ` · Floor ${loc.floor_number}` : ""}
                            </span>
                          </span>
                          {!loc.has_coordinates && !loc.indoor_node_id && (
                            <span className="text-[10px] font-semibold text-[#EA580C]">
                              No GPS
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  {externalResults.length > 0 && (
                    <div>
                      <p className="bg-[#F8FAFC] px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.06em] text-[#64748B]">
                        Google Places (External)
                      </p>
                      {externalResults.map((place) => (
                        <button
                          key={place.place_id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectExternalFromSearch(place);
                          }}
                          className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs transition-colors hover:bg-[#EFF6FF] cursor-pointer"
                        >
                          <Globe className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold text-[#0B1F3A]">
                              {place.name}
                            </span>
                            <span className="block truncate text-[11px] text-[#64748B]">
                              {place.formatted_address || place.primary_type || "External place"}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {!searchLoading && externalMessage && externalResults.length === 0 && (
                    <p className="border-t border-[#E2E8F0] px-3.5 py-2 text-[11px] text-[#92400E] bg-[#FFFBEB]">
                      {externalMessage}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Recent Destinations Chips */}
            {recentDestinations.length > 0 && (
              <div className="space-y-1.5">
                <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.06em] text-[#64748B]">
                  <History className="h-3 w-3" />
                  <span>{t("navigation.recentDestinations")}</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {recentDestinations.slice(0, 4).map((rec) => (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => {
                        if (rec.kind === "external" && rec.lat && rec.lng) {
                          handleSelectExternalFromSearch({
                            place_id: rec.id.replace(/^ext:/, ""),
                            name: rec.name,
                            formatted_address: rec.subtitle ?? null,
                            latitude: rec.lat,
                            longitude: rec.lng,
                            primary_type: null,
                            types: [],
                          });
                        } else {
                          const loc = locationMap.get(rec.id);
                          if (loc) handleSelectCampusFromSearch(loc);
                          else handleFloorNodeClick(rec.id);
                        }
                      }}
                      className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-[#0B1F3A] hover:border-[#93C5FD] hover:bg-[#EFF6FF] cursor-pointer"
                    >
                      {rec.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Mode Pill Tabs */}
            <div className="flex flex-wrap items-center gap-1.5" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={leftTab === "directions" && !accessibleOnly}
                onClick={() => handleModeToggle("walking")}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  leftTab === "directions" && !accessibleOnly
                    ? "bg-[#EFF6FF] text-[#1D4ED8]"
                    : "bg-[#F8FAFC] text-[#475569] hover:bg-[#EFF6FF]/60 hover:text-[#0B1F3A]"
                }`}
              >
                {t("navigation.tabWalking")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={leftTab === "directions" && accessibleOnly}
                onClick={() => handleModeToggle("stepfree")}
                className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  leftTab === "directions" && accessibleOnly
                    ? "bg-[#EFF6FF] text-[#1D4ED8]"
                    : "bg-[#F8FAFC] text-[#475569] hover:bg-[#EFF6FF]/60 hover:text-[#0B1F3A]"
                }`}
              >
                {accessibleOnly && <Accessibility className="h-3.5 w-3.5" />}
                {t("navigation.tabStepFree")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={leftTab === "buildings"}
                onClick={() => setLeftTab("buildings")}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  leftTab === "buildings"
                    ? "bg-[#EFF6FF] text-[#1D4ED8]"
                    : "bg-[#F8FAFC] text-[#475569] hover:bg-[#EFF6FF]/60 hover:text-[#0B1F3A]"
                }`}
              >
                {t("navigation.tabBuildings")}
              </button>
            </div>

            {leftTab === "directions" ? (
              <div className="flex flex-1 flex-col gap-3.5">
                <div className="flex items-start justify-between gap-2 pt-0.5">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#0B1F3A]">
                      {t("navigation.directionsHeading")}
                    </h3>
                    <p className="truncate text-xs text-[#64748B]">
                      {resolvedDestinationName || t("navigation.emptyDescription")}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={gpsBusy}
                      title={t("navigation.useMyLocation")}
                      aria-label={t("navigation.useMyLocation")}
                      onClick={handleUseMyLocation}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                        useGpsAsOrigin
                          ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]"
                          : "border-[#E2E8F0] text-[#475569] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
                      }`}
                    >
                      {gpsBusy ? <Spinner size="sm" /> : <LocateFixed className="h-3.5 w-3.5" />}
                      <span className="hidden sm:inline">GPS</span>
                    </button>
                    {!externalDest && (
                      <button
                        type="button"
                        title={t("navigation.swap")}
                        aria-label={t("navigation.swap")}
                        onClick={() => {
                          setUseGpsAsOrigin(false);
                          const prev = sourceId;
                          setSourceId(destinationId);
                          setDestinationId(prev);
                          setActiveStepIdx(null);
                          if (destinationId && prev) {
                            void computeRoute({ src: destinationId, dst: prev, useGps: false });
                          }
                        }}
                        className="rounded-lg border border-[#E2E8F0] p-1.5 text-[#475569] hover:bg-[#EFF6FF] hover:text-[#1D4ED8] cursor-pointer"
                      >
                        <ArrowUpDown className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {(hybridResult || outdoorRoutes.length > 0) && (
                      <button
                        type="button"
                        title={t("navigation.clearRoute")}
                        aria-label={t("navigation.clearRoute")}
                        onClick={handleClearRoute}
                        className="rounded-lg border border-[#E2E8F0] p-1.5 text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {gpsStatus && (
                  <p
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
                      useGpsAsOrigin
                        ? "bg-[#ECFDF5] text-[#065F46]"
                        : "bg-[#FFFBEB] text-[#92400E]"
                    }`}
                  >
                    {gpsStatus}
                  </p>
                )}

                {/* Origin & Destination selectors */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3 rounded-xl bg-[#F8FAFC] px-3 py-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1D4ED8]">
                      {useGpsAsOrigin ? (
                        <LocateFixed className="h-4 w-4" />
                      ) : (
                        <Navigation className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#0B1F3A]">
                          {useGpsAsOrigin
                            ? t("navigation.currentGpsOrigin")
                            : t("navigation.youAreHere")}
                        </p>
                        {useGpsAsOrigin && (
                          <button
                            type="button"
                            onClick={() => setUseGpsAsOrigin(false)}
                            className="text-[10px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                          >
                            Manual
                          </button>
                        )}
                      </div>
                      <select
                        aria-label={t("navigation.sourceLabel")}
                        value={useGpsAsOrigin ? "__gps__" : sourceId}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "__gps__") {
                            handleUseMyLocation();
                            return;
                          }
                          setUseGpsAsOrigin(false);
                          setSourceId(val);
                          setActiveStepIdx(null);
                          if (val && (destinationId || externalDest)) {
                            void computeRoute({ src: val, useGps: false });
                          }
                        }}
                        className="mt-0.5 w-full truncate bg-transparent text-[11px] font-medium text-[#64748B] focus:outline-none cursor-pointer"
                      >
                        {useGpsAsOrigin && userGps && (
                          <option value="__gps__">
                            Current GPS ({userGps.lat.toFixed(4)}, {userGps.lng.toFixed(4)})
                          </option>
                        )}
                        <option value="">{t("navigation.selectNodePlaceholder")}</option>
                        {sourceId &&
                          !startingCandidates.some((l) => l.id === sourceId) &&
                          nodeMap.has(sourceId) && (
                            <option value={sourceId}>
                              {nodeMap.get(sourceId)!.name} · {nodeMap.get(sourceId)!.building} (
                              {nodeMap.get(sourceId)!.floor})
                            </option>
                          )}
                        {startingCandidates.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name}
                            {loc.building_name ? ` · ${loc.building_name}` : ""}
                            {loc.floor_number ? ` (${loc.floor_number})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 rounded-xl bg-[#F8FAFC] px-3 py-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E4E4F2] text-[#4B4E6E]">
                      {externalDest ? (
                        <Globe className="h-4 w-4" />
                      ) : (
                        <MapPin className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[#0B1F3A]">
                        {resolvedDestinationName || t("navigation.destinationLabel")}
                      </p>
                      <select
                        aria-label={t("navigation.destinationLabel")}
                        value={externalDest ? "__ext__" : destinationId}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "__ext__") return;
                          const loc = locationMap.get(val);
                          if (loc) handleSelectCampusFromSearch(loc);
                          else {
                            setExternalDest(null);
                            setDestinationId(val);
                            setActiveStepIdx(null);
                            if (val) void computeRoute({ dst: val, extDst: null });
                          }
                        }}
                        className="mt-0.5 w-full truncate bg-transparent text-[11px] font-medium text-[#64748B] focus:outline-none cursor-pointer"
                      >
                        {externalDest && (
                          <option value="__ext__">External: {externalDest.name}</option>
                        )}
                        <option value="">{t("navigation.selectNodePlaceholder")}</option>
                        {locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name}
                            {loc.building_name ? ` · ${loc.building_name}` : ""}
                            {loc.floor_number ? ` (${loc.floor_number})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Route Preview Panel */}
                <div aria-live="polite" className="max-h-[330px] space-y-3 overflow-y-auto pr-0.5">
                  {routeError && (
                    <div className="flex items-start gap-2 rounded-xl border border-[#DC2626]/40 bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#991B1B]">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
                      <span>{routeError}</span>
                    </div>
                  )}

                  {!routeError && activeOutdoorRoute && (
                    <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF]/60 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[#1D4ED8]">
                          <Footprints className="h-3.5 w-3.5" />
                          <span>
                            {hybridResult?.mode === "hybrid"
                              ? t("navigation.step1Outdoor")
                              : t("navigation.outdoorSegment")}
                          </span>
                        </p>
                        <span className="text-[11px] font-bold text-[#065F46]">
                          {formatDurationLabel(activeOutdoorRoute.durationSeconds)} ·{" "}
                          {formatDistanceLabel(activeOutdoorRoute.distanceMeters)}
                        </span>
                      </div>

                      {outdoorRoutes.length > 1 && (
                        <div className="flex flex-wrap gap-1.5">
                          {outdoorRoutes.map((opt) => (
                            <button
                              key={opt.index}
                              type="button"
                              onClick={() => {
                                setSelectedOutdoorIdx(opt.index);
                                setMapMode("google");
                              }}
                              className={`rounded-lg border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                                opt.index === activeOutdoorRoute.index
                                  ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                                  : "border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#EFF6FF]"
                              }`}
                            >
                              {opt.index === 0 ? "Recommended" : `Alt ${opt.index}`} ·{" "}
                              {formatDistanceLabel(opt.distanceMeters)}
                            </button>
                          ))}
                        </div>
                      )}

                      <ol className="space-y-1.5">
                        {activeOutdoorRoute.steps.map((st, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2 text-[11px] text-[#0B1F3A]"
                          >
                            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#1D4ED8] text-[9px] font-bold text-white">
                              {idx + 1}
                            </span>
                            <span className="flex-1">
                              {st.instruction}{" "}
                              <span className="text-[#64748B]">
                                ({formatDistanceLabel(st.distanceMeters)})
                              </span>
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {!routeError &&
                    !activeOutdoorRoute &&
                    hybridResult?.outdoor &&
                    hybridResult.outdoor.status !== "ready" && (
                      <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-[11px] leading-relaxed text-[#92400E]">
                        {hybridResult.outdoor.message}
                      </div>
                    )}

                  {!routeError && hybridResult?.transition && (
                    <div className="rounded-xl border border-[#F5B700]/60 bg-[#FFFBEB] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-[0.04em] text-[#92400E]">
                          {t("navigation.transitionHeading")}
                        </p>
                        {hybridResult.transition.qr_code && (
                          <Badge tone="amber">{hybridResult.transition.qr_code}</Badge>
                        )}
                      </div>
                      <p className="text-xs leading-relaxed text-[#78350F]">
                        {hybridResult.transition.handover_instruction}
                      </p>
                      <button
                        type="button"
                        onClick={handleSwitchToTransitionFloor}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#132F56] cursor-pointer"
                      >
                        <Layers className="h-3.5 w-3.5 text-[#F5B700]" />
                        <span>{t("navigation.switchToIndoorBtn")}</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  )}

                  {!routeError && hybridResult?.indoor && (
                    <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[#0B1F3A]">
                          <Building2 className="h-3.5 w-3.5 text-[#1D4ED8]" />
                          <span>
                            {hybridResult.mode === "hybrid"
                              ? t("navigation.step2Indoor")
                              : t("navigation.indoorSegment")}
                          </span>
                        </p>
                        <span className="text-[11px] font-semibold text-[#475569]">
                          {hybridResult.indoor.total_distance_m} m · ~
                          {hybridResult.indoor.estimated_minutes} min
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {hybridResult.indoor.floor_number && (
                          <Badge tone="navy">Floor {hybridResult.indoor.floor_number}</Badge>
                        )}
                        {hybridResult.indoor.room_number && (
                          <Badge tone="info">Room {hybridResult.indoor.room_number}</Badge>
                        )}
                        {hybridResult.indoor.accessible && (
                          <Badge tone="success">Lift / Ramp</Badge>
                        )}
                      </div>

                      <ol className="space-y-1.5">
                        {hybridResult.indoor.steps.map((step, idx) => {
                          const isCurrent = activeStepIdx === idx;
                          return (
                            <li key={`${step.from}-${step.to}-${idx}`}>
                              <button
                                type="button"
                                onClick={() => handleSelectIndoorStep(idx)}
                                className={`flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer ${
                                  isCurrent
                                    ? "bg-[#EFF6FF] ring-1 ring-[#1D4ED8]/30"
                                    : "hover:bg-white"
                                }`}
                              >
                                <span
                                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                                    isCurrent
                                      ? "bg-[#1D4ED8] text-white"
                                      : "bg-[#E2E8F0] text-[#0B1F3A]"
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block text-xs font-semibold leading-snug text-[#0B1F3A]">
                                    {step.instruction}
                                  </span>
                                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#64748B]">
                                    <span>{step.distance_m} m</span>
                                    {step.floor_change && (
                                      <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 font-semibold text-[#92400E]">
                                        {t("navigation.floorChangeTag")}
                                      </span>
                                    )}
                                  </span>
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                  )}

                  {!routeError && !hybridResult && !activeOutdoorRoute && !routing && (
                    <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-4 text-center text-xs text-[#64748B]">
                      {t("navigation.emptyDescription")}
                    </div>
                  )}
                </div>

                {/* Primary START NAVIGATION Button / Indoor Step Bar */}
                <div className="mt-auto pt-2">
                  {activeStepIdx !== null && indoorRoute && indoorRoute.steps.length > 0 ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={activeStepIdx <= 0}
                        onClick={() => handleSelectIndoorStep(activeStepIdx - 1)}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#0B1F3A] disabled:opacity-40 hover:bg-[#F8FAFC] cursor-pointer"
                        aria-label="Previous step"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeStepIdx < indoorRoute.steps.length - 1) {
                            handleSelectIndoorStep(activeStepIdx + 1);
                          } else {
                            setActiveStepIdx(null);
                            setMapMode("overview");
                          }
                        }}
                        className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1D4ED8] px-4 text-xs sm:text-sm font-semibold text-white shadow-[0_6px_18px_rgba(29,78,216,0.28)] hover:bg-[#1E40AF] cursor-pointer"
                      >
                        <span>
                          {activeStepIdx < indoorRoute.steps.length - 1
                            ? `Indoor ${activeStepIdx + 1}/${indoorRoute.steps.length} · Next`
                            : "Finish navigation"}
                        </span>
                        {activeStepIdx < indoorRoute.steps.length - 1 && (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveStepIdx(null);
                          setMapMode(browserApiKey ? "google" : "overview");
                        }}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#FEE2E2] hover:text-[#991B1B] cursor-pointer"
                        aria-label="Stop navigation"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={routing || (!destinationId && !externalDest)}
                      onClick={handleStartNavigation}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1A73E8] px-4 py-3 text-sm font-bold text-white shadow-[0_6px_18px_rgba(26,115,232,0.32)] transition-colors hover:bg-[#1557B0] disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1A73E8] focus-visible:ring-offset-2"
                    >
                      {routing ? (
                        <>
                          <Spinner size="sm" />
                          <span>{t("navigation.findingRoute")}</span>
                        </>
                      ) : (
                        <>
                          <Navigation className="h-4 w-4" />
                          <span>{t("navigation.startNavigation")}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              /* BUILDINGS & QR TAB */
              <div className="flex flex-1 flex-col gap-4 overflow-y-auto">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMapMode("google")}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                      mapMode === "google"
                        ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]"
                        : "border-[#E2E8F0] bg-[#F8FAFC] text-[#0B1F3A] hover:bg-[#EFF6FF]/60"
                    }`}
                  >
                    <MapIcon className="h-3.5 w-3.5" />
                    <span>Google Map</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMapMode("overview");
                      handleCenterMap();
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                      mapMode === "overview"
                        ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]"
                        : "border-[#E2E8F0] bg-[#F8FAFC] text-[#0B1F3A] hover:bg-[#EFF6FF]/60"
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Overview</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {buildings.map((b) => {
                    const active = mapMode === "floor" && b.id === activeBuildingId;
                    return (
                      <div
                        key={b.id}
                        className={`rounded-xl border p-3 transition-colors ${
                          active
                            ? "border-[#1D4ED8]/50 bg-[#EFF6FF]"
                            : "border-[#E2E8F0] bg-[#F8FAFC]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleBuildingSelect(b, true)}
                          className="flex w-full items-center gap-2.5 text-left cursor-pointer"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1D4ED8]">
                            <Building2 className="h-4 w-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-semibold text-[#0B1F3A]">
                              {b.name}
                            </span>
                            <span className="block text-[11px] text-[#64748B]">
                              {b.node_count} rooms &amp; junctions
                            </span>
                          </span>
                        </button>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {b.floors.map((fl) => {
                            const flActive = active && activeFloor === fl;
                            const hasRoute = routeFloorKeys.has(`${b.name}::${fl}`);
                            return (
                              <button
                                key={fl}
                                type="button"
                                onClick={() => {
                                  setActiveBuildingId(b.id);
                                  setActiveFloor(fl);
                                  setMapMode("floor");
                                }}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                                  flActive
                                    ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                                    : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
                                }`}
                              >
                                <span>{fl}</span>
                                {hasRoute && (
                                  <span
                                    aria-label={t("navigation.floorHasRoute")}
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      flActive ? "bg-white" : "bg-[#1D4ED8]"
                                    }`}
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {!visitorMode && (
                  <div className="mt-auto space-y-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-[#0B1F3A]">
                        <QrCode className="h-3.5 w-3.5 text-[#1D4ED8]" />
                        <span>{t("navigation.qrTitle")}</span>
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleNativeQrScan()}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-semibold text-[#0B1F3A] hover:bg-[#EFF6FF] cursor-pointer"
                      >
                        <Camera className="h-3 w-3" />
                        <span>{t("navigation.qrScan")}</span>
                      </button>
                    </div>
                    <form onSubmit={handleQrSubmit} className="flex items-end gap-2">
                      <div className="min-w-0 flex-1">
                        <Input
                          label={t("navigation.qrInputLabel")}
                          value={qrInput}
                          onChange={(e) => setQrInput(e.target.value)}
                          placeholder={t("navigation.qrPlaceholder")}
                        />
                      </div>
                      <Button
                        type="submit"
                        disabled={qrBusy || !qrInput.trim()}
                        className="shrink-0"
                      >
                        {t("navigation.qrApply")}
                      </Button>
                    </form>
                    <div className="flex flex-wrap gap-1.5">
                      {DEMO_QR_CODES.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => {
                            setQrInput(code);
                            void applyQrCode(code);
                          }}
                          className="rounded-lg border border-[#E2E8F0] bg-white px-2 py-0.5 text-[10px] font-medium text-[#0B1F3A] hover:border-[#93C5FD] hover:bg-[#EFF6FF] cursor-pointer"
                        >
                          {code}
                        </button>
                      ))}
                    </div>
                    {qrBanner && (
                      <p className="rounded-lg border border-[#22C55E]/30 bg-[#DCFCE7] px-2.5 py-1.5 text-[11px] font-medium text-[#166534]">
                        {qrBanner}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </aside>

          {/* RIGHT INTERACTIVE MAP CANVAS */}
          <div className="relative flex min-h-[500px] lg:min-h-[640px] flex-col overflow-hidden rounded-[20px] border border-[#E2E8F0] bg-[#E6F5EC] shadow-[0_2px_12px_rgba(11,31,58,0.04)]">
            <div className="pointer-events-auto absolute left-3.5 top-3.5 z-20 flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white/95 p-1 shadow-[0_4px_14px_rgba(11,31,58,0.1)] backdrop-blur">
                <button
                  type="button"
                  onClick={() => setMapMode("google")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer transition-colors ${
                    mapMode === "google"
                      ? "bg-[#0B1F3A] text-white"
                      : "text-[#475569] hover:bg-[#EFF6FF]"
                  }`}
                >
                  <MapIcon className="h-3.5 w-3.5" />
                  <span>{t("navigation.layerGoogle")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMapMode("overview")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer transition-colors ${
                    mapMode === "overview"
                      ? "bg-[#0B1F3A] text-white"
                      : "text-[#475569] hover:bg-[#EFF6FF]"
                  }`}
                >
                  {t("navigation.layerOverview")}
                </button>
                <button
                  type="button"
                  onClick={() => setMapMode("floor")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer transition-colors ${
                    mapMode === "floor"
                      ? "bg-[#0B1F3A] text-white"
                      : "text-[#475569] hover:bg-[#EFF6FF]"
                  }`}
                >
                  {t("navigation.layerIndoor")}
                </button>
              </div>

              {mapMode === "floor" && activeBuilding && (
                <div className="flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white/95 p-1 shadow-[0_4px_14px_rgba(11,31,58,0.1)] backdrop-blur">
                  <select
                    aria-label={t("navigation.buildingTabs")}
                    value={activeBuildingId}
                    onChange={(e) => {
                      const found = buildings.find((b) => b.id === e.target.value);
                      if (found) handleBuildingSelect(found, true);
                    }}
                    className="bg-transparent px-1.5 text-xs font-semibold text-[#0B1F3A] focus:outline-none cursor-pointer"
                  >
                    {buildings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  {activeBuilding.floors.map((fl) => {
                    const active = fl === activeFloor;
                    const hasRoute = routeFloorKeys.has(`${activeBuilding.name}::${fl}`);
                    return (
                      <button
                        key={fl}
                        type="button"
                        onClick={() => setActiveFloor(fl)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold cursor-pointer ${
                          active ? "bg-[#EFF6FF] text-[#1D4ED8]" : "text-[#475569] hover:bg-[#EFF6FF]"
                        }`}
                      >
                        <span>{fl}</span>
                        {hasRoute && <span className="h-1.5 w-1.5 rounded-full bg-[#1D4ED8]" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className={`h-full flex-1 ${mapMode === "google" ? "block" : "hidden"}`}>
              <GoogleCampusMap
                config={mapsConfig}
                browserApiKey={browserApiKey}
                locations={locations}
                selectedLocationId={externalDest ? null : destinationId}
                sourceLocationId={useGpsAsOrigin ? null : sourceId}
                destinationCoords={resolvedDestinationCoords}
                destinationLabel={resolvedDestinationName}
                userGps={userGps}
                userHeading={userHeading}
                userHeadingReliable={userHeadingReliable}
                routes={outdoorRoutes}
                selectedRouteIndex={selectedOutdoorIdx}
                onSelectRouteIndex={setSelectedOutdoorIdx}
                onNavigateToLocation={(loc) => handleSelectCampusFromSearch(loc)}
                onSetStartLocation={(loc) => {
                  setUseGpsAsOrigin(false);
                  setSourceId(loc.id);
                  if (destinationId || externalDest) {
                    void computeRoute({ src: loc.id, useGps: false });
                  }
                }}
                onSwitchToIndoor={handleSwitchToTransitionFloor}
                canManageLocations={canManageLocations}
                onOpenManageLocations={() => setManagerOpen(true)}
                mapType={mapType}
                onMapTypeChange={setMapType}
              />
            </div>

            {mapMode !== "google" && (
              <div
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="relative flex-1 overflow-hidden cursor-grab active:cursor-grabbing"
              >
                <div
                  className="h-full w-full transition-transform duration-150 ease-out"
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    transformOrigin: "center center",
                  }}
                >
                  {mapMode === "overview" ? (
                    <CampusOverviewSvg
                      buildings={buildings}
                      routePath={indoorRoute?.path ?? []}
                      nodeMap={nodeMap}
                      sourceId={sourceNodeIdForSvg}
                      destinationId={destNodeIdForSvg}
                      activeBuildingId={activeBuildingId}
                      onSelectBuilding={(b) => handleBuildingSelect(b, true)}
                    />
                  ) : (
                    activeBuilding && (
                      <FloorPlanSvg
                        buildingName={activeBuilding.name}
                        floor={activeFloor}
                        nodes={activeNodes}
                        edges={activeEdges}
                        routePath={indoorRoute?.path ?? []}
                        sourceId={sourceNodeIdForSvg}
                        destinationId={destNodeIdForSvg}
                        onSelectNode={handleFloorNodeClick}
                        highlightedNodeId={highlightedNodeId}
                      />
                    )
                  )}
                </div>

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3.5 top-3.5 z-10 inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white/95 px-2.5 py-1.5 text-xs font-bold text-[#0B1F3A] shadow-[0_4px_14px_rgba(11,31,58,0.08)] backdrop-blur"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                  <span>N</span>
                </div>

                <div className="pointer-events-none absolute bottom-3.5 left-3.5 z-10 hidden sm:flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[#E2E8F0] bg-white/90 px-3 py-1.5 text-[11px] font-medium text-[#475569] shadow-[0_4px_14px_rgba(11,31,58,0.06)] backdrop-blur">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#3B82F6] ring-2 ring-white" />
                    {t("navigation.legendStart")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#1D4ED8] ring-2 ring-white" />
                    {t("navigation.legendEnd")}
                  </span>
                  {mapMode === "floor" && (
                    <>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-xs bg-[#0369A1]" />
                        {t("navigation.legendLift")}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-xs bg-[#64748B]" />
                        {t("navigation.legendStairs")}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#15803D]" />
                        {t("navigation.legendRamp")}
                      </span>
                    </>
                  )}
                </div>

                <div className="absolute bottom-3.5 right-3.5 z-10 flex flex-col gap-1.5">
                  <button
                    type="button"
                    aria-label="Zoom in"
                    onClick={handleZoomIn}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white/95 text-[#0B1F3A] shadow-sm hover:bg-[#EFF6FF] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom out"
                    onClick={handleZoomOut}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white/95 text-[#0B1F3A] shadow-sm hover:bg-[#EFF6FF] cursor-pointer"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dedicated Full-Screen Google Maps-Style Active Navigation HUD */}
      {isOverlayOpen && (
        <ActiveNavigationOverlay
          sessionState={sessionState}
          destinationName={resolvedDestinationName || "Destination"}
          destinationCoords={resolvedDestinationCoords}
          hasIndoorDestination={Boolean(hybridResult?.indoor)}
          config={mapsConfig}
          browserApiKey={browserApiKey}
          locations={locations}
          routes={outdoorRoutes}
          selectedRouteIndex={selectedOutdoorIdx}
          match={routeMatch}
          userGps={userGps}
          gpsAccuracy={gpsAccuracy}
          gpsError={gpsError}
          userHeading={userHeading}
          userHeadingReliable={userHeadingReliable}
          voiceMuted={voiceMuted}
          voiceSupported={voiceRef.current.isSupported}
          rerouteMessage={rerouteMessage}
          isOffline={isOffline}
          mapType={mapType}
          onMapTypeChange={setMapType}
          onToggleVoice={handleToggleVoice}
          onRetryGps={startGpsWatch}
          onExit={stopNavigation}
          onOpenIndoorFloor={() => {
            stopNavigation();
            handleSwitchToTransitionFloor();
          }}
        />
      )}

      {canManageLocations && (
        <CampusLocationsManager
          open={managerOpen}
          locations={locations}
          indoorNodeIds={allNodes.map((n) => n.id).sort()}
          onClose={() => setManagerOpen(false)}
          onChanged={loadGraphData}
        />
      )}
    </div>
  );

  if (visitorMode) {
    return (
      <div className="min-h-screen bg-[#F4F6FA]">
        <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-[#0B1F3A] text-white">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1D4ED8] text-white">
                <MapPin className="h-4 w-4 text-[#F5B700]" />
              </div>
              <div>
                <p className="text-sm font-bold leading-tight">{t("brand.name")}</p>
                <p className="text-[11px] text-[#CBD5E1]">{t("navigation.visitorBadge")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <LanguageSwitcher variant="dark" />
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] px-3 py-1.5 text-xs font-bold text-[#0B1F3A] hover:bg-[#EAB308]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Sign in</span>
              </Link>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">{content}</main>
      </div>
    );
  }

  return <AppShell title={t("nav.navigation")}>{content}</AppShell>;
}
