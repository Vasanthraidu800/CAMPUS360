import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  KeyRound,
  Layers,
  MapPinOff,
  Maximize2,
  Minimize2,
  Settings,
} from "lucide-react";

import type {
  CampusLocation,
  LatLng,
  MapsConfigResponse,
} from "../../types/navigation";
import {
  formatLocationTypeLabel,
  loadGoogleMapsLibraries,
  onGoogleMapsAuthFailure,
} from "../../utils/googleMapsLoader";
import type { ActiveOutdoorRoute } from "../../utils/outdoorNavigationEngine";
import { Button, Spinner } from "../ui";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface GoogleCampusMapHandle {
  recenter: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetNorth: () => void;
  fitRoute: () => void;
}

interface GoogleCampusMapProps {
  config: MapsConfigResponse | null;
  browserApiKey: string;
  locations: CampusLocation[];
  selectedLocationId: string | null;
  sourceLocationId: string | null;
  destinationCoords?: LatLng | null;
  destinationLabel?: string | null;
  userGps: LatLng | null;
  userHeading?: number | null;
  userHeadingReliable?: boolean;
  routes: ActiveOutdoorRoute[];
  selectedRouteIndex: number;
  onSelectRouteIndex?: (idx: number) => void;
  onNavigateToLocation?: (loc: CampusLocation) => void;
  onSetStartLocation?: (loc: CampusLocation) => void;
  onSwitchToIndoor?: () => void;
  canManageLocations?: boolean;
  onOpenManageLocations?: () => void;
  mapType: "roadmap" | "hybrid";
  onMapTypeChange: (mode: "roadmap" | "hybrid") => void;
  activeNavigation?: boolean;
  followUser?: boolean;
  onUserPan?: () => void;
  onHeadingChange?: (heading: number) => void;
  hideBuiltInControls?: boolean;
}

const MARKER_COLORS: Record<string, { bg: string; label: string }> = {
  gate: { bg: "#0B1F3A", label: "G" },
  academic_block: { bg: "#1D4ED8", label: "A" },
  admin_block: { bg: "#0F2A4D", label: "AD" },
  library: { bg: "#7C3AED", label: "L" },
  laboratory: { bg: "#0284C7", label: "LB" },
  classroom: { bg: "#2563EB", label: "C" },
  office: { bg: "#334155", label: "O" },
  canteen: { bg: "#EA580C", label: "F" },
  auditorium: { bg: "#DB2777", label: "AU" },
  parking: { bg: "#475569", label: "P" },
  hostel: { bg: "#0D9488", label: "H" },
  sports: { bg: "#059669", label: "S" },
  facility: { bg: "#64748B", label: "FC" },
  entrance: { bg: "#059669", label: "E" },
  building: { bg: "#1D4ED8", label: "B" },
};

function createCampusPinElement(type: string, highlighted: boolean): HTMLElement {
  const meta = MARKER_COLORS[type] ?? MARKER_COLORS.facility;
  const size = highlighted ? 40 : 32;
  const wrap = document.createElement("div");
  wrap.style.cssText = `cursor:pointer;transform:translateY(${highlighted ? 2 : 0}px);transition:transform 150ms ease;`;
  wrap.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size + 8}" viewBox="0 0 40 48">
    <path d="M20 2C11.2 2 4 9.1 4 17.8c0 11.4 16 27.6 16 27.6s16-16.2 16-27.6C36 9.1 28.8 2 20 2z" fill="${meta.bg}" stroke="${highlighted ? "#F5B700" : "#FFFFFF"}" stroke-width="${highlighted ? 3.5 : 2.2}"/>
    <circle cx="20" cy="18" r="10.5" fill="rgba(255,255,255,0.18)"/>
    <text x="20" y="21.5" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="${meta.label.length > 1 ? 8.5 : 10}" font-weight="700" fill="#FFFFFF">${meta.label}</text>
  </svg>`;
  return wrap;
}

function createDestinationPinElement(): HTMLElement {
  const wrap = document.createElement("div");
  wrap.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="38" height="46" viewBox="0 0 40 48">
    <path d="M20 2C11.2 2 4 9.1 4 17.8c0 11.4 16 27.6 16 27.6s16-16.2 16-27.6C36 9.1 28.8 2 20 2z" fill="#DC2626" stroke="#FFFFFF" stroke-width="2.5"/>
    <circle cx="20" cy="18" r="7" fill="#FFFFFF"/>
    <circle cx="20" cy="18" r="3.5" fill="#DC2626"/>
  </svg>`;
  return wrap;
}

function createUserLocationElement(): { root: HTMLElement; cone: HTMLElement } {
  const root = document.createElement("div");
  root.style.cssText =
    "position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;";

  const cone = document.createElement("div");
  cone.style.cssText =
    "position:absolute;inset:0;display:none;align-items:flex-start;justify-content:center;transform-origin:center center;transition:transform 220ms linear;";
  cone.innerHTML = `<svg width="44" height="44" viewBox="0 0 44 44" xmlns="http://www.w3.org/2000/svg">
    <path d="M22 2 L32 22 L22 18 L12 22 Z" fill="#1A73E8" fill-opacity="0.38" stroke="#1A73E8" stroke-width="0.8"/>
  </svg>`;

  const dot = document.createElement("div");
  dot.style.cssText =
    "position:relative;z-index:2;width:18px;height:18px;border-radius:999px;background:#1A73E8;border:3px solid #FFFFFF;box-shadow:0 2px 8px rgba(26,115,232,0.55);";

  root.appendChild(cone);
  root.appendChild(dot);
  return { root, cone };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function clearAdvancedMarker(marker: any): void {
  if (!marker) return;
  marker.map = null;
}

export const GoogleCampusMap = forwardRef<GoogleCampusMapHandle, GoogleCampusMapProps>(
  function GoogleCampusMap(
    {
      config,
      browserApiKey,
      locations,
      selectedLocationId,
      sourceLocationId,
      destinationCoords = null,
      destinationLabel = null,
      userGps,
      userHeading = null,
      userHeadingReliable = false,
      routes,
      selectedRouteIndex,
      onSelectRouteIndex,
      onNavigateToLocation,
      onSetStartLocation,
      onSwitchToIndoor,
      canManageLocations = false,
      onOpenManageLocations,
      mapType,
      onMapTypeChange,
      activeNavigation = false,
      followUser = true,
      onUserPan,
      onHeadingChange,
      hideBuiltInControls = false,
    },
    ref
  ) {
    const { t } = useTranslation();
    const containerRef = useRef<HTMLDivElement | null>(null);
    const mapHostRef = useRef<HTMLDivElement | null>(null);
    const mapInstanceRef = useRef<any>(null);
    const libsRef = useRef<any>(null);
    const infoWindowRef = useRef<any>(null);
    const campusMarkersRef = useRef<any[]>([]);
    const destMarkerRef = useRef<any>(null);
    const userMarkerRef = useRef<any>(null);
    const userConeRef = useRef<HTMLElement | null>(null);
    const polylinesRef = useRef<any[]>([]);
    const boundaryRef = useRef<any>(null);
    const mapHeadingRef = useRef<number>(0);

    const [sdkStatus, setSdkStatus] = useState<
      "idle" | "loading" | "ready" | "missing_key" | "auth_error" | "load_error"
    >(() => (browserApiKey.trim() ? "loading" : "missing_key"));
    const [sdkErrorDetail, setSdkErrorDetail] = useState<string | null>(null);
    const [isFullscreen, setIsFullscreen] = useState(false);

    const mappedLocations = locations.filter(
      (l) => l.latitude !== null && l.longitude !== null
    );

    const fitActiveRouteBounds = () => {
      const map = mapInstanceRef.current;
      const gmaps = libsRef.current?.maps;
      if (!map || !gmaps) return;
      const active = routes.find((r) => r.index === selectedRouteIndex) ?? routes[0];
      if (!active || active.path.length === 0) return;
      const bounds = new gmaps.LatLngBounds();
      active.path.forEach((pt) => bounds.extend(pt));
      if (userGps) bounds.extend(userGps);
      if (destinationCoords) bounds.extend(destinationCoords);
      map.fitBounds(bounds, activeNavigation ? { top: 150, bottom: 170, left: 48, right: 48 } : 64);
    };

    useImperativeHandle(ref, () => ({
      recenter: () => {
        const map = mapInstanceRef.current;
        if (!map) return;
        const target = userGps ?? routes[0]?.path[0] ?? config?.campus_center;
        if (!target) return;
        if (typeof map.moveCamera === "function") {
          map.moveCamera({
            center: target,
            zoom: activeNavigation ? 18 : Math.max(17, map.getZoom() || 17),
            heading:
              activeNavigation && userHeadingReliable && userHeading !== null
                ? userHeading
                : mapHeadingRef.current,
            tilt: activeNavigation ? 40 : 0,
          });
        } else {
          map.panTo(target);
          map.setZoom(activeNavigation ? 18 : 17);
        }
      },
      zoomIn: () => {
        const map = mapInstanceRef.current;
        if (map) map.setZoom((map.getZoom() ?? 16) + 1);
      },
      zoomOut: () => {
        const map = mapInstanceRef.current;
        if (map) map.setZoom(Math.max(3, (map.getZoom() ?? 16) - 1));
      },
      resetNorth: () => {
        const map = mapInstanceRef.current;
        if (!map) return;
        if (typeof map.moveCamera === "function") {
          map.moveCamera({ heading: 0, tilt: 0 });
        } else if (typeof map.setHeading === "function") {
          map.setHeading(0);
        }
        mapHeadingRef.current = 0;
        onHeadingChange?.(0);
      },
      fitRoute: fitActiveRouteBounds,
    }));

    // Listen for Google Maps authentication failures (invalid key / referrer / billing)
    useEffect(() => {
      return onGoogleMapsAuthFailure(() => {
        setSdkStatus("auth_error");
        setSdkErrorDetail(t("navigation.mapsAuthError"));
      });
    }, [t]);

    // Load modern Maps JS libraries once per session
    useEffect(() => {
      const key = browserApiKey.trim();
      if (!key) {
        setSdkStatus("missing_key");
        return;
      }
      let active = true;
      setSdkStatus("loading");
      setSdkErrorDetail(null);

      loadGoogleMapsLibraries(key)
        .then((libs) => {
          if (!active) return;
          libsRef.current = libs;
          setSdkStatus("ready");
        })
        .catch((err: Error) => {
          if (!active) return;
          if (err.message === "GOOGLE_MAPS_AUTH_FAILURE") {
            setSdkStatus("auth_error");
            setSdkErrorDetail(t("navigation.mapsAuthError"));
          } else if (err.message === "GOOGLE_MAPS_KEY_MISSING") {
            setSdkStatus("missing_key");
          } else {
            setSdkStatus("load_error");
            setSdkErrorDetail(t("navigation.mapsLoadError"));
          }
        });

      return () => {
        active = false;
      };
    }, [browserApiKey, t]);

    // Initialize vector Map instance once (DEMO_MAP_ID fallback enables AdvancedMarkerElement & heading rotation)
    useEffect(() => {
      if (sdkStatus !== "ready" || !mapHostRef.current || !libsRef.current) return;
      if (mapInstanceRef.current) return;

      const { Map: GMap, maps } = libsRef.current;
      const center =
        config?.campus_center ??
        (mappedLocations[0]
          ? {
              lat: mappedLocations[0].latitude!,
              lng: mappedLocations[0].longitude!,
            }
          : { lat: 20.5937, lng: 78.9629 });
      const initialZoom =
        config?.campus_center || mappedLocations.length > 0
          ? config?.campus_default_zoom ?? 17
          : 5;

      const map = new GMap(mapHostRef.current, {
        center,
        zoom: initialZoom,
        mapTypeId: mapType,
        mapId: (config?.map_id || "").trim() || "DEMO_MAP_ID",
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        zoomControl: false,
        rotateControl: false,
        gestureHandling: "greedy",
      });

      map.addListener("dragstart", () => {
        onUserPan?.();
      });
      map.addListener("heading_changed", () => {
        const h = Number(map.getHeading?.() ?? 0) || 0;
        mapHeadingRef.current = h;
        onHeadingChange?.(h);
        if (userConeRef.current && userHeadingReliable && userHeading !== null) {
          userConeRef.current.style.transform = `rotate(${userHeading - h}deg)`;
        }
      });

      mapInstanceRef.current = map;
      infoWindowRef.current = new maps.InfoWindow();
    }, [
      sdkStatus,
      config,
      mappedLocations,
      mapType,
      onUserPan,
      onHeadingChange,
      userHeading,
      userHeadingReliable,
    ]);

    // Sync Standard / Satellite map type
    useEffect(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.setMapTypeId(mapType);
      }
    }, [mapType]);

    // Draw optional verified campus boundary polygon
    useEffect(() => {
      const map = mapInstanceRef.current;
      const gmaps = libsRef.current?.maps;
      if (!map || !gmaps) return;

      if (boundaryRef.current) {
        boundaryRef.current.setMap(null);
        boundaryRef.current = null;
      }

      if (config?.campus_boundary && config.campus_boundary.length >= 3) {
        boundaryRef.current = new gmaps.Polygon({
          paths: config.campus_boundary,
          strokeColor: "#0B1F3A",
          strokeOpacity: 0.85,
          strokeWeight: 2,
          fillColor: "#1D4ED8",
          fillOpacity: 0.08,
          clickable: false,
        });
        boundaryRef.current.setMap(map);
      }
    }, [config?.campus_boundary, sdkStatus]);

    // Render campus location markers using AdvancedMarkerElement (zero deprecated Marker!)
    useEffect(() => {
      const map = mapInstanceRef.current;
      const libs = libsRef.current;
      if (!map || !libs?.AdvancedMarkerElement) return;

      campusMarkersRef.current.forEach(clearAdvancedMarker);
      campusMarkersRef.current = [];

      const { AdvancedMarkerElement, maps } = libs;
      const bounds = new maps.LatLngBounds();
      let hasBounds = false;

      for (const loc of mappedLocations) {
        const pos = { lat: loc.latitude!, lng: loc.longitude! };
        const isHighlighted =
          loc.id === selectedLocationId || loc.id === sourceLocationId;
        const marker = new AdvancedMarkerElement({
          map,
          position: pos,
          title: loc.name,
          content: createCampusPinElement(loc.location_type, isHighlighted),
          zIndex: isHighlighted ? 20 : 10,
        });

        marker.addListener("click", () => {
          const metaParts = [
            formatLocationTypeLabel(loc.location_type),
            loc.building_name,
            loc.floor_number ? `Floor ${loc.floor_number}` : null,
            loc.room_number ? `Room ${loc.room_number}` : null,
          ].filter(Boolean);

          const navBtnId = `c360-nav-${loc.id}`;
          const startBtnId = `c360-start-${loc.id}`;
          const html = `
            <div style="font-family:Inter,sans-serif;max-width:260px;color:#0B1F3A;padding:2px">
              <div style="font-size:11px;font-weight:700;color:#1D4ED8;text-transform:uppercase;letter-spacing:0.04em">${escapeHtml(metaParts.join(" · "))}</div>
              <div style="font-size:15px;font-weight:700;margin-top:3px">${escapeHtml(loc.name)}</div>
              <div style="font-size:12px;color:#475569;margin-top:4px;line-height:1.45">${escapeHtml(loc.description || "")}</div>
              ${loc.entrance_info ? `<div style="font-size:11px;color:#065F46;background:#ECFDF5;border-radius:8px;padding:6px 8px;margin-top:6px"><strong>Entrance:</strong> ${escapeHtml(loc.entrance_info)}</div>` : ""}
              <div style="display:flex;gap:6px;margin-top:10px">
                <button id="${startBtnId}" style="flex:1;padding:6px 8px;border-radius:8px;border:1px solid #CBD5E1;background:#FFFFFF;color:#0B1F3A;font-size:11px;font-weight:600;cursor:pointer">Set Start</button>
                <button id="${navBtnId}" style="flex:1;padding:6px 8px;border-radius:8px;border:none;background:#1D4ED8;color:#FFFFFF;font-size:11px;font-weight:600;cursor:pointer">Navigate Here</button>
              </div>
            </div>
          `;
          infoWindowRef.current?.setContent(html);
          infoWindowRef.current?.open({ map, anchor: marker });

          maps.event.addListenerOnce(infoWindowRef.current, "domready", () => {
            document.getElementById(navBtnId)?.addEventListener("click", () => {
              onNavigateToLocation?.(loc);
              infoWindowRef.current?.close();
            });
            document.getElementById(startBtnId)?.addEventListener("click", () => {
              onSetStartLocation?.(loc);
              infoWindowRef.current?.close();
            });
          });
        });

        campusMarkersRef.current.push(marker);
        bounds.extend(pos);
        hasBounds = true;
      }

      if (hasBounds && routes.length === 0 && !activeNavigation) {
        if (mappedLocations.length === 1) {
          map.setCenter({
            lat: mappedLocations[0].latitude!,
            lng: mappedLocations[0].longitude!,
          });
          map.setZoom(config?.campus_default_zoom ?? 17);
        } else {
          map.fitBounds(bounds, 56);
        }
      }
    }, [
      mappedLocations,
      selectedLocationId,
      sourceLocationId,
      routes.length,
      activeNavigation,
      config?.campus_default_zoom,
      onNavigateToLocation,
      onSetStartLocation,
      sdkStatus,
    ]);

    // Dedicated Destination Bullseye Marker
    useEffect(() => {
      const map = mapInstanceRef.current;
      const libs = libsRef.current;
      if (!map || !libs?.AdvancedMarkerElement) return;

      clearAdvancedMarker(destMarkerRef.current);
      destMarkerRef.current = null;
      if (!destinationCoords) return;

      destMarkerRef.current = new libs.AdvancedMarkerElement({
        map,
        position: destinationCoords,
        title: destinationLabel || "Destination",
        content: createDestinationPinElement(),
        zIndex: 25,
      });
    }, [destinationCoords, destinationLabel, sdkStatus]);

    // Live User GPS Marker with heading cone rotated via CSS transform
    useEffect(() => {
      const map = mapInstanceRef.current;
      const libs = libsRef.current;
      if (!map || !libs?.AdvancedMarkerElement) return;

      if (!userGps) {
        clearAdvancedMarker(userMarkerRef.current);
        userMarkerRef.current = null;
        userConeRef.current = null;
        return;
      }

      if (!userMarkerRef.current) {
        const { root, cone } = createUserLocationElement();
        userConeRef.current = cone;
        userMarkerRef.current = new libs.AdvancedMarkerElement({
          map,
          position: userGps,
          title: "Your live GPS location",
          content: root,
          zIndex: 40,
        });
      } else {
        userMarkerRef.current.position = userGps;
      }

      if (userConeRef.current) {
        if (userHeadingReliable && userHeading !== null) {
          userConeRef.current.style.display = "flex";
          userConeRef.current.style.transform = `rotate(${userHeading - mapHeadingRef.current}deg)`;
        } else {
          userConeRef.current.style.display = "none";
        }
      }

      // Smooth camera tracking during active navigation
      if (activeNavigation && followUser) {
        if (typeof map.moveCamera === "function") {
          map.moveCamera({
            center: userGps,
            zoom: Math.max(18, map.getZoom() || 18),
            heading:
              userHeadingReliable && userHeading !== null
                ? userHeading
                : mapHeadingRef.current,
            tilt: 42,
          });
        } else {
          map.panTo(userGps);
        }
      }
    }, [
      userGps,
      userHeading,
      userHeadingReliable,
      activeNavigation,
      followUser,
      sdkStatus,
    ]);

    // Render Google-style outlined blue route polylines + clickable alternatives
    useEffect(() => {
      const map = mapInstanceRef.current;
      const gmaps = libsRef.current?.maps;
      if (!map || !gmaps) return;

      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];

      if (routes.length === 0) return;

      const sorted = routes
        .slice()
        .sort((a, b) =>
          a.index === selectedRouteIndex ? 1 : b.index === selectedRouteIndex ? -1 : 0
        );

      for (const option of sorted) {
        if (option.path.length < 2) continue;
        const isSelected = option.index === selectedRouteIndex;
        if (isSelected) {
          // Contrasting outer casing line (Google Maps active route aesthetic)
          const casing = new gmaps.Polyline({
            path: option.path,
            map,
            strokeColor: "#174EA6",
            strokeOpacity: 0.9,
            strokeWeight: activeNavigation ? 12 : 10,
            zIndex: 14,
            clickable: false,
          });
          const inner = new gmaps.Polyline({
            path: option.path,
            map,
            strokeColor: "#1A73E8",
            strokeOpacity: 1,
            strokeWeight: activeNavigation ? 7.5 : 6,
            zIndex: 15,
            clickable: false,
          });
          polylinesRef.current.push(casing, inner);
        } else {
          const alt = new gmaps.Polyline({
            path: option.path,
            map,
            strokeColor: "#64748B",
            strokeOpacity: 0.6,
            strokeWeight: 5,
            zIndex: 6,
            clickable: true,
          });
          alt.addListener("click", () => onSelectRouteIndex?.(option.index));
          polylinesRef.current.push(alt);
        }
      }

      if (!activeNavigation) {
        fitActiveRouteBounds();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [routes, selectedRouteIndex, activeNavigation, sdkStatus]);

    const toggleFullscreen = async () => {
      if (!containerRef.current) return;
      try {
        if (!document.fullscreenElement) {
          await containerRef.current.requestFullscreen();
          setIsFullscreen(true);
        } else {
          await document.exitFullscreen();
          setIsFullscreen(false);
        }
      } catch {
        // Ignore blocked fullscreen
      }
    };

    useEffect(() => {
      const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
      document.addEventListener("fullscreenchange", onFsChange);
      return () => document.removeEventListener("fullscreenchange", onFsChange);
    }, []);

    const showConfigFallback =
      sdkStatus === "missing_key" ||
      sdkStatus === "auth_error" ||
      sdkStatus === "load_error";

    return (
      <div
        ref={containerRef}
        className="relative h-full min-h-[460px] w-full overflow-hidden rounded-[20px] border border-[#E2E8F0] bg-[#0B1F3A]"
      >
        <div
          ref={mapHostRef}
          className={`h-full min-h-[460px] w-full ${showConfigFallback ? "hidden" : "block"}`}
        />

        {!showConfigFallback && !hideBuiltInControls && (
          <div className="pointer-events-auto absolute right-3.5 top-3.5 z-20 flex items-center gap-2">
            <div className="flex items-center rounded-xl border border-[#E2E8F0] bg-white/95 p-1 shadow-[0_4px_14px_rgba(11,31,58,0.12)] backdrop-blur">
              <button
                type="button"
                onClick={() => onMapTypeChange("roadmap")}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer transition-colors ${
                  mapType === "roadmap"
                    ? "bg-[#0B1F3A] text-white"
                    : "text-[#475569] hover:bg-[#EFF6FF]"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>{t("navigation.mapStandard")}</span>
              </button>
              <button
                type="button"
                onClick={() => onMapTypeChange("hybrid")}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer transition-colors ${
                  mapType === "hybrid"
                    ? "bg-[#0B1F3A] text-white"
                    : "text-[#475569] hover:bg-[#EFF6FF]"
                }`}
              >
                {t("navigation.mapSatellite")}
              </button>
            </div>
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white/95 text-[#0B1F3A] shadow-[0_4px_14px_rgba(11,31,58,0.12)] backdrop-blur hover:bg-[#EFF6FF] cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </button>
          </div>
        )}

        {sdkStatus === "ready" &&
          mappedLocations.length === 0 &&
          routes.length === 0 &&
          !hideBuiltInControls && (
            <div className="absolute bottom-4 left-4 right-4 z-20 mx-auto max-w-xl rounded-2xl border border-[#F5B700]/50 bg-[#0B1F3A]/95 p-4 text-white shadow-xl backdrop-blur">
              <div className="flex items-start gap-3">
                <MapPinOff className="mt-0.5 h-5 w-5 shrink-0 text-[#F5B700]" />
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-sm font-bold">{t("navigation.coordsMissingTitle")}</p>
                  <p className="text-xs leading-relaxed text-[#CBD5E1]">
                    {t("navigation.coordsMissingBanner", {
                      count: config?.missing_coordinates_count ?? locations.length,
                    })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {canManageLocations && onOpenManageLocations && (
                      <Button
                        variant="gold"
                        className="px-3 py-1.5 text-xs"
                        onClick={onOpenManageLocations}
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>{t("navigation.manageLocationsBtn")}</span>
                      </Button>
                    )}
                    {onSwitchToIndoor && (
                      <Button
                        variant="ghost"
                        className="border-white/20 bg-white/10 px-3 py-1.5 text-xs text-white hover:bg-white/20"
                        onClick={onSwitchToIndoor}
                      >
                        {t("navigation.switchToIndoorBtn")}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

        {sdkStatus === "loading" && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#0B1F3A] text-white">
            <Spinner size="md" />
            <p className="text-sm font-medium text-[#CBD5E1]">
              {t("navigation.mapsLoading")}
            </p>
          </div>
        )}

        {showConfigFallback && (
          <div className="flex h-full min-h-[460px] flex-col items-center justify-center bg-gradient-to-br from-[#0B1F3A] via-[#0F2A4D] to-[#132F56] p-6 text-center text-white sm:p-10">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F5B700]/15 text-[#F5B700] ring-1 ring-[#F5B700]/30">
              {sdkStatus === "missing_key" ? (
                <KeyRound className="h-7 w-7" />
              ) : (
                <AlertTriangle className="h-7 w-7" />
              )}
            </div>
            <h3 className="mt-5 text-xl font-bold tracking-tight">
              {sdkStatus === "missing_key"
                ? t("navigation.mapsNotConfiguredTitle")
                : t("navigation.mapsUnavailableTitle")}
            </h3>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-[#CBD5E1]">
              {sdkStatus === "missing_key"
                ? t("navigation.mapsNotConfiguredDesc")
                : sdkErrorDetail || t("navigation.mapsLoadError")}
            </p>

            <div className="mt-5 w-full max-w-lg rounded-2xl border border-white/10 bg-white/5 p-4 text-left text-xs text-[#E2E8F0]">
              <p className="font-semibold text-[#FCD34D]">
                {t("navigation.mapsChecklistHeading")}
              </p>
              <ul className="mt-2 space-y-1.5 font-mono text-[11px] text-[#CBD5E1]">
                <li>
                  • VITE_GOOGLE_MAPS_BROWSER_API_KEY{" "}
                  <span
                    className={
                      browserApiKey.trim() ? "text-[#6EE7B7]" : "text-[#FDBA74]"
                    }
                  >
                    ({browserApiKey.trim() ? "configured" : "missing"})
                  </span>
                </li>
                <li>
                  • GOOGLE_MAPS_SERVER_API_KEY{" "}
                  <span
                    className={
                      config?.server_routes_configured
                        ? "text-[#6EE7B7]"
                        : "text-[#FDBA74]"
                    }
                  >
                    ({config?.server_routes_configured ? "configured" : "missing"})
                  </span>
                </li>
                <li>
                  • Campus GPS coordinates:{" "}
                  <span
                    className={
                      mappedLocations.length > 0 ? "text-[#6EE7B7]" : "text-[#FDBA74]"
                    }
                  >
                    {config
                      ? `${config.configured_locations_count}/${config.total_locations_count} configured`
                      : "loading..."}
                  </span>
                </li>
              </ul>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              {onSwitchToIndoor && (
                <Button variant="gold" onClick={onSwitchToIndoor}>
                  {t("navigation.switchToIndoorBtn")}
                </Button>
              )}
              {canManageLocations && onOpenManageLocations && (
                <Button
                  variant="ghost"
                  className="border-white/25 bg-white/10 text-white hover:bg-white/20"
                  onClick={onOpenManageLocations}
                >
                  <Settings className="h-4 w-4" />
                  <span>{t("navigation.manageLocationsBtn")}</span>
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }
);
