import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CheckCircle2,
  Compass,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Layers,
  LocateFixed,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Route as RouteIcon,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

import type { CampusLocation, LatLng, MapsConfigResponse } from "../../types/navigation";
import {
  formatDistanceLabel,
  formatDurationLabel,
  formatEtaClock,
  type ActiveOutdoorRoute,
  type NavigationSessionState,
  type RouteMatchResult,
} from "../../utils/outdoorNavigationEngine";
import { GoogleCampusMap, type GoogleCampusMapHandle } from "./GoogleCampusMap";

interface ActiveNavigationOverlayProps {
  sessionState: NavigationSessionState;
  destinationName: string;
  destinationCoords: LatLng | null;
  hasIndoorDestination: boolean;
  config: MapsConfigResponse | null;
  browserApiKey: string;
  locations: CampusLocation[];
  routes: ActiveOutdoorRoute[];
  selectedRouteIndex: number;
  match: RouteMatchResult | null;
  userGps: LatLng | null;
  gpsAccuracy: number | null;
  gpsError: string | null;
  userHeading: number | null;
  userHeadingReliable: boolean;
  voiceMuted: boolean;
  voiceSupported: boolean;
  rerouteMessage: string | null;
  isOffline: boolean;
  mapType: "roadmap" | "hybrid";
  onMapTypeChange: (mode: "roadmap" | "hybrid") => void;
  onToggleVoice: () => void;
  onRetryGps: () => void;
  onExit: () => void;
  onOpenIndoorFloor: () => void;
}

function ManeuverIcon({
  maneuver,
  className = "h-8 w-8",
}: {
  maneuver?: string | null;
  className?: string;
}) {
  const m = (maneuver || "").toUpperCase();
  if (m.includes("UTURN")) return <RotateCcw className={className} />;
  if (m.includes("SLIGHT_LEFT") || m.includes("KEEP_LEFT")) return <ArrowUpLeft className={className} />;
  if (m.includes("SLIGHT_RIGHT") || m.includes("KEEP_RIGHT")) return <ArrowUpRight className={className} />;
  if (m.includes("LEFT")) return <CornerUpLeft className={className} />;
  if (m.includes("RIGHT")) return <CornerUpRight className={className} />;
  if (m.includes("ARRIV") || m.includes("DEST")) return <Flag className={className} />;
  return <ArrowUp className={className} />;
}

export function ActiveNavigationOverlay({
  sessionState,
  destinationName,
  destinationCoords,
  hasIndoorDestination,
  config,
  browserApiKey,
  locations,
  routes,
  selectedRouteIndex,
  match,
  userGps,
  gpsAccuracy,
  gpsError,
  userHeading,
  userHeadingReliable,
  voiceMuted,
  voiceSupported,
  rerouteMessage,
  isOffline,
  mapType,
  onMapTypeChange,
  onToggleVoice,
  onRetryGps,
  onExit,
  onOpenIndoorFloor,
}: ActiveNavigationOverlayProps) {
  const { t } = useTranslation();
  const mapRef = useRef<GoogleCampusMapHandle | null>(null);
  const [followUser, setFollowUser] = useState(true);
  const [mapHeading, setMapHeading] = useState(0);
  const [confirmExit, setConfirmExit] = useState(false);

  const activeRoute =
    routes.find((r) => r.index === selectedRouteIndex) ?? routes[0] ?? null;

  const stepIndex = match?.currentStepIndex ?? 0;
  const currentStep = activeRoute?.steps[stepIndex] ?? null;
  const nextStep = activeRoute?.steps[stepIndex + 1] ?? null;

  const distanceToTurn =
    match?.distanceToNextManeuverMeters ?? currentStep?.distanceMeters ?? activeRoute?.distanceMeters ?? 0;
  const remainingDist =
    match?.remainingDistanceMeters ?? activeRoute?.distanceMeters ?? 0;
  const remainingSec =
    match?.remainingDurationSeconds ?? activeRoute?.durationSeconds ?? 0;
  const etaMs = match?.etaTimestampMs ?? Date.now() + remainingSec * 1000;
  const progressPct = Math.round((match?.progressRatio ?? 0) * 100);
  const poorGps = gpsAccuracy !== null && gpsAccuracy > 35;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#0B1F3A]"
      role="dialog"
      aria-modal="true"
      aria-label={`Active navigation to ${destinationName}`}
    >
      {/* FULL-SCREEN LIVE GOOGLE MAP */}
      <div className="absolute inset-0">
        <GoogleCampusMap
          ref={mapRef}
          config={config}
          browserApiKey={browserApiKey}
          locations={locations}
          selectedLocationId={null}
          sourceLocationId={null}
          destinationCoords={destinationCoords}
          destinationLabel={destinationName}
          userGps={userGps}
          userHeading={userHeading}
          userHeadingReliable={userHeadingReliable}
          routes={routes}
          selectedRouteIndex={selectedRouteIndex}
          mapType={mapType}
          onMapTypeChange={onMapTypeChange}
          activeNavigation={sessionState === "NAVIGATING" || sessionState === "REROUTING"}
          followUser={followUser}
          onUserPan={() => setFollowUser(false)}
          onHeadingChange={setMapHeading}
          hideBuiltInControls
        />
      </div>

      {/* TOP: Google Maps-style Turn-by-Turn Maneuver Card */}
      <header
        className="pointer-events-none relative z-20 px-3 pt-3 sm:px-5 sm:pt-4"
        style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
      >
        <div className="pointer-events-auto mx-auto max-w-2xl overflow-hidden rounded-2xl shadow-[0_12px_36px_rgba(11,31,58,0.35)]">
          {/* Primary Maneuver Banner (Deep Emerald like Google Maps active turn card) */}
          <div className="flex items-start gap-3.5 bg-[#0F5132] px-4 py-3.5 text-white sm:px-5 sm:py-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white sm:h-14 sm:w-14">
              {sessionState === "ARRIVED" ? (
                <Flag className="h-7 w-7 sm:h-8 sm:w-8 text-[#F5B700]" />
              ) : (
                <ManeuverIcon
                  maneuver={currentStep?.maneuver}
                  className="h-7 w-7 sm:h-8 sm:w-8"
                />
              )}
            </div>

            <div className="min-w-0 flex-1">
              {sessionState === "ARRIVED" ? (
                <>
                  <p className="text-xl font-bold leading-tight sm:text-2xl">
                    {t("navigation.arrivedTitle")}
                  </p>
                  <p className="mt-0.5 truncate text-sm text-[#D1FAE5]">
                    {destinationName}
                  </p>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                      {formatDistanceLabel(distanceToTurn)}
                    </span>
                    {currentStep?.roadName && (
                      <span className="truncate rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#ECFDF5]">
                        {currentStep.roadName}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-semibold leading-snug text-white sm:text-base">
                    {currentStep?.instruction || `Follow the highlighted route to ${destinationName}`}
                  </p>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleVoice}
              disabled={!voiceSupported}
              aria-label={voiceMuted ? "Unmute voice guidance" : "Mute voice guidance"}
              title={
                !voiceSupported
                  ? "Voice synthesis unavailable in this browser"
                  : voiceMuted
                  ? "Unmute voice"
                  : "Mute voice"
              }
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/25 transition-colors cursor-pointer disabled:opacity-40 ${
                voiceMuted ? "bg-white/10 text-[#CBD5E1]" : "bg-white text-[#0F5132]"
              }`}
            >
              {voiceMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </button>
          </div>

          {/* Secondary "Then ..." Next Maneuver Preview */}
          {sessionState !== "ARRIVED" && nextStep && (
            <div className="flex items-center gap-2.5 bg-[#0A3622] px-4 py-2 text-xs font-semibold text-[#D1FAE5] sm:px-5">
              <span className="uppercase tracking-wide opacity-80">Then</span>
              <ManeuverIcon maneuver={nextStep.maneuver} className="h-4 w-4 shrink-0" />
              <span className="truncate flex-1">{nextStep.instruction}</span>
              <span className="shrink-0 opacity-85">
                {formatDistanceLabel(nextStep.distanceMeters)}
              </span>
            </div>
          )}

          {/* Status Strip: Rerouting / GPS Accuracy / Offline / Error */}
          {(sessionState === "REROUTING" || rerouteMessage || gpsError || poorGps || isOffline) && (
            <div className="flex flex-wrap items-center gap-2 bg-[#0B1F3A] px-4 py-2 text-[11px] font-semibold text-white">
              {sessionState === "REROUTING" && (
                <span className="inline-flex items-center gap-1.5 text-[#FCD34D]">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span>{t("navigation.reroutingStatus")}</span>
                </span>
              )}
              {rerouteMessage && sessionState !== "REROUTING" && (
                <span className="inline-flex items-center gap-1.5 text-[#FDBA74]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>{rerouteMessage}</span>
                </span>
              )}
              {isOffline && (
                <span className="inline-flex items-center gap-1.5 text-[#FCA5A5]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Offline — keeping last loaded route</span>
                </span>
              )}
              {gpsError && (
                <span className="inline-flex items-center gap-2 text-[#FCA5A5]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{gpsError}</span>
                  <button
                    type="button"
                    onClick={onRetryGps}
                    className="rounded bg-white/15 px-2 py-0.5 text-[10px] text-white hover:bg-white/25 cursor-pointer"
                  >
                    Retry GPS
                  </button>
                </span>
              )}
              {!gpsError && poorGps && (
                <span className="inline-flex items-center gap-1.5 text-[#FDE68A]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Low GPS accuracy (±{Math.round(gpsAccuracy!)} m)</span>
                </span>
              )}
            </div>
          )}
        </div>
      </header>

      {/* RIGHT FLOATING TOUCH CONTROLS (Compass, Re-center, Overview, Zoom, Layer) */}
      <div className="pointer-events-none relative z-20 flex flex-1 items-center justify-end px-3 sm:px-5">
        <div className="pointer-events-auto flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => mapRef.current?.resetNorth()}
            aria-label="Reset compass to North-up"
            title="North up"
            className="flex h-11 w-11 flex-col items-center justify-center rounded-full border border-[#E2E8F0] bg-white text-[#0B1F3A] shadow-lg hover:bg-[#EFF6FF] cursor-pointer"
          >
            <Compass
              className="h-5 w-5 text-[#DC2626] transition-transform"
              style={{ transform: `rotate(${-mapHeading}deg)` }}
            />
          </button>

          <button
            type="button"
            onClick={() => onMapTypeChange(mapType === "roadmap" ? "hybrid" : "roadmap")}
            aria-label="Toggle Standard and Satellite map"
            title={mapType === "roadmap" ? "Satellite" : "Standard"}
            className={`flex h-11 w-11 items-center justify-center rounded-full border border-[#E2E8F0] shadow-lg cursor-pointer ${
              mapType === "hybrid"
                ? "bg-[#0B1F3A] text-white"
                : "bg-white text-[#0B1F3A] hover:bg-[#EFF6FF]"
            }`}
          >
            <Layers className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setFollowUser(false);
              mapRef.current?.fitRoute();
            }}
            aria-label="Show route overview"
            title="Route overview"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[#E2E8F0] bg-white text-[#0B1F3A] shadow-lg hover:bg-[#EFF6FF] cursor-pointer"
          >
            <RouteIcon className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setFollowUser(true);
              mapRef.current?.recenter();
            }}
            aria-label="Re-center on my location"
            title="Re-center"
            className={`flex h-11 w-11 items-center justify-center rounded-full border shadow-lg cursor-pointer ${
              followUser
                ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                : "border-[#E2E8F0] bg-white text-[#1D4ED8] hover:bg-[#EFF6FF]"
            }`}
          >
            <LocateFixed className="h-5 w-5" />
          </button>

          <div className="hidden flex-col overflow-hidden rounded-full border border-[#E2E8F0] bg-white shadow-lg sm:flex">
            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn()}
              aria-label="Zoom in"
              className="flex h-10 w-11 items-center justify-center text-[#0B1F3A] hover:bg-[#EFF6FF] cursor-pointer border-b border-[#E2E8F0]"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut()}
              aria-label="Zoom out"
              className="flex h-10 w-11 items-center justify-center text-[#0B1F3A] hover:bg-[#EFF6FF] cursor-pointer"
            >
              <Minus className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* BOTTOM: Google Maps-style ETA / Distance / Progress / Exit Sheet */}
      <footer
        className="pointer-events-none relative z-20 px-3 pb-3 sm:px-5 sm:pb-5"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        {sessionState === "ARRIVED" ? (
          <div className="pointer-events-auto mx-auto max-w-xl rounded-3xl border border-[#A7F3D0] bg-white p-5 shadow-[0_12px_40px_rgba(11,31,58,0.28)]">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-7 w-7 shrink-0 text-[#059669]" />
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-bold text-[#0B1F3A]">
                  {t("navigation.arrivedTitle")}
                </h3>
                <p className="mt-0.5 text-sm text-[#64748B]">
                  {destinationName}
                  {activeRoute ? ` · ${formatDistanceLabel(activeRoute.distanceMeters)}` : ""}
                </p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2.5">
              {hasIndoorDestination && (
                <button
                  type="button"
                  onClick={onOpenIndoorFloor}
                  className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#0B1F3A] px-4 py-3 text-sm font-bold text-white hover:bg-[#132F56] cursor-pointer"
                >
                  <Layers className="h-4 w-4 text-[#F5B700]" />
                  <span>{t("navigation.switchToIndoorBtn")}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onExit}
                className="flex flex-1 items-center justify-center rounded-2xl bg-[#1D4ED8] px-4 py-3 text-sm font-bold text-white hover:bg-[#1E40AF] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <div className="pointer-events-auto mx-auto max-w-2xl overflow-hidden rounded-3xl border border-[#E2E8F0] bg-white shadow-[0_12px_40px_rgba(11,31,58,0.28)]">
            {/* Progress Bar */}
            <div className="h-1.5 w-full bg-[#E2E8F0]">
              <div
                className="h-full bg-[#1A73E8] transition-all duration-300"
                style={{ width: `${Math.max(4, progressPct)}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4">
              {/* Exit Button */}
              <button
                type="button"
                onClick={() => setConfirmExit(true)}
                aria-label="Exit navigation"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
              >
                <X className="h-6 w-6" />
              </button>

              {/* Center ETA / Distance / Arrival Clock */}
              <div className="min-w-0 flex-1 text-center">
                <p className="text-xl font-extrabold tracking-tight text-[#065F46] sm:text-2xl">
                  {formatDurationLabel(remainingSec)}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-[#475569] sm:text-sm">
                  {formatDistanceLabel(remainingDist)} · {formatEtaClock(etaMs)} ETA
                  {userGps ? "" : " · Waiting for GPS"}
                </p>
              </div>

              {/* Voice Button */}
              <button
                type="button"
                onClick={onToggleVoice}
                disabled={!voiceSupported}
                aria-label={voiceMuted ? "Unmute voice" : "Mute voice"}
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full border cursor-pointer disabled:opacity-40 ${
                  voiceMuted
                    ? "border-[#CBD5E1] bg-[#F8FAFC] text-[#64748B]"
                    : "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]"
                }`}
              >
                {voiceMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>
            </div>
          </div>
        )}
      </footer>

      {/* Exit Confirmation Dialog */}
      {confirmExit && (
        <div className="modal-backdrop fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-2xl">
            <h3 className="text-base font-bold text-[#0B1F3A]">
              {t("navigation.exitConfirmTitle")}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#64748B]">
              {t("navigation.exitConfirmDesc")}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmExit(false)}
                className="rounded-xl border border-[#CBD5E1] px-4 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                Continue
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmExit(false);
                  onExit();
                }}
                className="rounded-xl bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C] cursor-pointer"
              >
                Exit navigation
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
