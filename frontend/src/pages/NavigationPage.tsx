import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Accessibility,
  AlertTriangle,
  ArrowUpDown,
  Building2,
  Camera,
  Clock,
  Compass,
  Footprints,
  QrCode,
  Route as RouteIcon,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { FloorPlanSvg } from "../components/navigation/FloorPlanSvg";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Spinner,
  useToast,
} from "../components/ui";
import { api, ApiError } from "../services/api";
import type {
  BuildingFloorsResponse,
  BuildingSummary,
  NavEdge,
  NavNode,
  QRResolveResponse,
  RouteResponse,
} from "../types/navigation";

const DEMO_QR_CODES = [
  "QR-ADMIN-ENTRANCE",
  "QR-ACADEMIC-ENTRANCE",
  "QR-LIBRARY",
  "QR-EXAM-CELL",
  "QR-HOSTEL-OFFICE",
] as const;

export function NavigationPage() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();

  const [buildings, setBuildings] = useState<BuildingSummary[]>([]);
  const [floorsByBuilding, setFloorsByBuilding] = useState<
    Record<string, BuildingFloorsResponse>
  >({});
  const [destinations, setDestinations] = useState<NavNode[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeBuildingId, setActiveBuildingId] = useState<string>("");
  const [activeFloor, setActiveFloor] = useState<string>("");

  const [sourceFilter, setSourceFilter] = useState("");
  const [destFilter, setDestFilter] = useState("");
  const [sourceId, setSourceId] = useState<string>("admin-entrance-g1");
  const [destinationId, setDestinationId] = useState<string>("");
  const [accessibleOnly, setAccessibleOnly] = useState<boolean>(false);

  const [qrInput, setQrInput] = useState("");
  const [qrBanner, setQrBanner] = useState<string | null>(null);
  const [qrBusy, setQrBusy] = useState(false);

  const [routing, setRouting] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeResult, setRouteResult] = useState<RouteResponse | null>(null);

  const loadGraphData = useCallback(async () => {
    setInitialLoading(true);
    setLoadError(null);
    try {
      const [bList, destList] = await Promise.all([
        api.get<BuildingSummary[]>("/api/navigation/buildings"),
        api.get<NavNode[]>("/api/navigation/destinations"),
      ]);

      const floorResponses = await Promise.all(
        bList.map((b) =>
          api.get<BuildingFloorsResponse>(`/api/navigation/floors/${b.id}`)
        )
      );

      const floorMap: Record<string, BuildingFloorsResponse> = {};
      for (const fr of floorResponses) {
        floorMap[fr.building.id] = fr;
      }

      setBuildings(bList);
      setFloorsByBuilding(floorMap);
      setDestinations(destList);

      if (bList.length > 0) {
        setActiveBuildingId((prev) => prev || bList[0].id);
        setActiveFloor((prev) => prev || bList[0].floors[0] || "G1");
      }

      const paramDest = searchParams.get("destination");
      const paramSource = searchParams.get("source");
      if (paramSource) setSourceId(paramSource);
      if (paramDest) {
        setDestinationId(paramDest);
      } else if (destList.length > 0) {
        setDestinationId((prev) => prev || destList[0].id);
      }
    } catch (err) {
      setLoadError(
        err instanceof ApiError ? err.detail : t("navigation.loadError")
      );
    } finally {
      setInitialLoading(false);
    }
  }, [searchParams, t]);

  useEffect(() => {
    void loadGraphData();
  }, [loadGraphData]);

  const [autoRouted, setAutoRouted] = useState(false);
  useEffect(() => {
    // Navigate-there deep link: auto-compute route once graph + destination are ready
    if (!autoRouted && !initialLoading && searchParams.get("destination") && sourceId && destinationId) {
      setAutoRouted(true);
      void computeRoute();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRouted, initialLoading, destinationId]);

  // All nodes & edges across loaded buildings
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

  // Starting points = entrances + ramps + offices
  const startingCandidates = useMemo(() => {
    const list = allNodes.filter(
      (n) =>
        n.type === "entrance" || n.type === "office" || n.type === "ramp"
    );
    const q = sourceFilter.trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (n) =>
            n.name.toLowerCase().includes(q) ||
            n.building.toLowerCase().includes(q) ||
            n.id.toLowerCase().includes(q)
        )
      : list;
    return filtered.sort((a, b) => a.name.localeCompare(b.name));
  }, [allNodes, sourceFilter]);

  const filteredDestinations = useMemo(() => {
    const q = destFilter.trim().toLowerCase();
    if (!q) return destinations;
    return destinations.filter(
      (n) =>
        n.name.toLowerCase().includes(q) ||
        n.building.toLowerCase().includes(q) ||
        n.floor.toLowerCase().includes(q) ||
        n.id.toLowerCase().includes(q)
    );
  }, [destinations, destFilter]);

  // Floors touched by active route (for tab indicators)
  const routeFloorKeys = useMemo(() => {
    const set = new Set<string>();
    if (!routeResult) return set;
    for (const nid of routeResult.path) {
      const n = nodeMap.get(nid);
      if (n) set.add(`${n.building}::${n.floor}`);
    }
    return set;
  }, [routeResult, nodeMap]);

  const handleBuildingSelect = (building: BuildingSummary) => {
    setActiveBuildingId(building.id);
    if (!building.floors.includes(activeFloor)) {
      setActiveFloor(building.floors[0] ?? "G1");
    }
  };

  const applyQrCode = async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code || qrBusy) return;
    setQrBusy(true);
    try {
      const res = await api.get<QRResolveResponse>(
        `/api/navigation/qr/${encodeURIComponent(code)}`
      );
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

  const computeRoute = async () => {
    if (!sourceId || !destinationId || routing) return;
    setRouting(true);
    setRouteError(null);
    try {
      const res = await api.post<RouteResponse>("/api/navigation/route", {
        source_id: sourceId,
        destination_id: destinationId,
        accessible: accessibleOnly,
      });

      if (res.accessible) {
        const hasStairsNode = res.path.some(
          (nid) => nodeMap.get(nid)?.type === "stairs"
        );
        const hasStairsStep = res.steps.some(
          (s) => s.floor_change && s.instruction.toLowerCase().includes("stairs")
        );
        if (hasStairsNode || hasStairsStep) {
          setRouteResult(null);
          setRouteError(t("navigation.accessibleViolation"));
          return;
        }
      }

      setRouteResult(res);

      // Auto-switch visible floor to route's first segment
      const firstNode = nodeMap.get(res.path[0]);
      if (firstNode) {
        const b = buildings.find((item) => item.name === firstNode.building);
        if (b) setActiveBuildingId(b.id);
        setActiveFloor(firstNode.floor);
      }
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.detail : t("navigation.routeError");
      setRouteError(msg);
      showToast(msg, "error");
    } finally {
      setRouting(false);
    }
  };

  const activeBuilding = buildings.find((b) => b.id === activeBuildingId);
  const activeBuildingData = floorsByBuilding[activeBuildingId];
  const activeNodes: NavNode[] = activeBuildingData?.nodes ?? [];
  const activeEdges: NavEdge[] = activeBuildingData?.edges ?? [];

  return (
    <AppShell title={t("routes.navigation.title")}>
      <div className="space-y-5">
        <p className="text-sm text-(--ink-2)">
          {t("routes.navigation.subtitle")}
        </p>

        {initialLoading && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-7 h-80 animate-pulse bg-(--tint)">
              <div className="h-full w-full rounded-xl bg-(--tint)" />
            </Card>
            <Card className="lg:col-span-5 h-80 animate-pulse bg-(--tint)">
              <div className="h-full w-full rounded-xl bg-(--tint)" />
            </Card>
          </div>
        )}

        {!initialLoading && loadError && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)]">
            <p className="text-sm font-medium text-(--danger-text)">{loadError}</p>
            <Button variant="ghost" onClick={() => void loadGraphData()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!initialLoading && !loadError && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Map First in DOM for 360px single-column (Map above Controls); on lg placed right */}
            <div className="space-y-5 lg:order-2 lg:col-span-7">
              <Card className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  {/* Building Tabs */}
                  <div
                    role="tablist"
                    aria-label={t("navigation.buildingTabs")}
                    className="flex flex-wrap gap-1.5"
                  >
                    {buildings.map((b) => {
                      const active = b.id === activeBuildingId;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => handleBuildingSelect(b)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) ${
                            active
                              ? "border-(--line-strong) bg-(--solid) text-white"
                              : "border-(--line) bg-(--bg) text-(--ink) hover:bg-(--tint)"
                          }`}
                        >
                          <Building2 className="h-3.5 w-3.5" />
                          <span>{b.name}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Floor Tabs */}
                  {activeBuilding && (
                    <div
                      role="tablist"
                      aria-label={t("navigation.floorTabs")}
                      className="flex flex-wrap gap-1.5"
                    >
                      {activeBuilding.floors.map((fl) => {
                        const active = fl === activeFloor;
                        const hasRoute = routeFloorKeys.has(
                          `${activeBuilding.name}::${fl}`
                        );
                        return (
                          <button
                            key={fl}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            title={
                              hasRoute ? t("navigation.floorHasRoute") : undefined
                            }
                            onClick={() => setActiveFloor(fl)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) ${
                              active
                                ? "border-(--accent) bg-(--accent-soft) text-(--ink)"
                                : "border-(--line) bg-(--surface) text-(--ink) hover:bg-(--tint)"
                            }`}
                          >
                            <span>{fl}</span>
                            {hasRoute && (
                              <span
                                aria-label={t("navigation.floorHasRoute")}
                                className="h-2 w-2 rounded-full bg-(--accent)"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {activeBuilding && (
                  <FloorPlanSvg
                    buildingName={activeBuilding.name}
                    floor={activeFloor}
                    nodes={activeNodes}
                    edges={activeEdges}
                    routePath={routeResult?.path ?? []}
                    sourceId={sourceId}
                    destinationId={destinationId}
                  />
                )}
              </Card>

              {/* Route Output Panel */}
              <div aria-live="polite">
                {routeError && (
                  <Card className="flex items-start gap-2.5 border-[#EF4444]/40 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-(--danger-text)" />
                    <p className="text-sm font-medium text-(--danger-text)">
                      {routeError}
                    </p>
                  </Card>
                )}

                {!routeError && !routeResult && (
                  <EmptyState
                    icon={<Compass className="h-5 w-5" />}
                    title={t("navigation.emptyTitle")}
                    description={t("navigation.emptyDescription")}
                  />
                )}

                {!routeError && routeResult && (
                  <Card className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="navy">
                        <Footprints className="mr-1 h-3 w-3" />
                        {t("navigation.totalDistance", {
                          meters: routeResult.total_distance_m,
                        })}
                      </Badge>
                      <Badge tone="neutral">
                        <Clock className="mr-1 h-3 w-3" />
                        {t("navigation.estMinutes", {
                          mins: routeResult.estimated_minutes,
                        })}
                      </Badge>
                      {routeResult.accessible && (
                        <Badge tone="success">
                          <Accessibility className="mr-1 h-3 w-3" />
                          {t("navigation.accessibleBadge")}
                        </Badge>
                      )}
                      <span className="text-xs text-(--ink-2)">
                        <strong>{t("navigation.buildingsCrossed")}:</strong>{" "}
                        {routeResult.buildings_crossed.join(" → ")}
                      </span>
                    </div>

                    <div>
                      <h2 className="text-sm font-semibold text-(--ink)">
                        {t("navigation.stepsHeading")}
                      </h2>
                      <ol className="mt-3 space-y-2.5">
                        {routeResult.steps.map((step, idx) => (
                          <li
                            key={`${step.from}-${step.to}-${idx}`}
                            className={`flex items-start gap-3 rounded-xl border p-3 ${
                              step.floor_change
                                ? "border-(--line-strong) bg-(--accent-soft)"
                                : "border-(--line) bg-(--bg)"
                            }`}
                          >
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                step.floor_change
                                  ? "bg-(--accent) text-(--ink)"
                                  : "bg-(--solid) text-white"
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-(--ink)">
                                {step.instruction}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-(--muted)">
                                <span>
                                  {t("navigation.stepDistance", {
                                    meters: step.distance_m,
                                  })}
                                </span>
                                {step.floor_change && (
                                  <Badge tone="amber">
                                    {t("navigation.floorChangeTag")}
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </li>
                        ))}
                      </ol>
                    </div>
                  </Card>
                )}
              </div>
            </div>

            {/* Controls Panel (below map at 360px, left column on lg) */}
            <div className="space-y-4 lg:order-1 lg:col-span-5">
              <Card className="space-y-4">
                <div className="space-y-2">
                  <label
                    htmlFor="nav-source-filter"
                    className="block text-sm font-medium text-(--ink)"
                  >
                    {t("navigation.sourceLabel")}
                  </label>
                  <input
                    id="nav-source-filter"
                    type="search"
                    value={sourceFilter}
                    onChange={(e) => setSourceFilter(e.target.value)}
                    placeholder={t("navigation.sourceSearchPlaceholder")}
                    className="w-full rounded-xl border border-(--line) bg-(--bg) px-3 py-2 text-xs text-(--ink) placeholder:text-(--muted) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
                  />
                  <select
                    aria-label={t("navigation.sourceLabel")}
                    value={sourceId}
                    onChange={(e) => setSourceId(e.target.value)}
                    className="w-full rounded-xl border border-(--line) bg-(--surface) px-3 py-2.5 text-sm text-(--ink) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
                  >
                    <option value="">{t("navigation.selectNodePlaceholder")}</option>
                    {startingCandidates.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name} ({n.building} · {n.floor})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex justify-center">
                  <Button
                    variant="ghost"
                    className="px-3 py-1.5 text-xs"
                    onClick={() => {
                      const prevSource = sourceId;
                      setSourceId(destinationId);
                      setDestinationId(prevSource);
                    }}
                  >
                    <ArrowUpDown className="h-3.5 w-3.5" />
                    <span>{t("navigation.swap")}</span>
                  </Button>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="nav-dest-filter"
                    className="block text-sm font-medium text-(--ink)"
                  >
                    {t("navigation.destinationLabel")}
                  </label>
                  <input
                    id="nav-dest-filter"
                    type="search"
                    value={destFilter}
                    onChange={(e) => setDestFilter(e.target.value)}
                    placeholder={t("navigation.destinationSearchPlaceholder")}
                    className="w-full rounded-xl border border-(--line) bg-(--bg) px-3 py-2 text-xs text-(--ink) placeholder:text-(--muted) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
                  />
                  <select
                    aria-label={t("navigation.destinationLabel")}
                    value={destinationId}
                    onChange={(e) => setDestinationId(e.target.value)}
                    className="w-full rounded-xl border border-(--line) bg-(--surface) px-3 py-2.5 text-sm text-(--ink) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
                  >
                    <option value="">{t("navigation.selectNodePlaceholder")}</option>
                    {destinationId &&
                      !filteredDestinations.some((n) => n.id === destinationId) &&
                      nodeMap.has(destinationId) && (
                        <option value={destinationId}>
                          {nodeMap.get(destinationId)!.name} (
                          {nodeMap.get(destinationId)!.building} ·{" "}
                          {nodeMap.get(destinationId)!.floor})
                        </option>
                      )}
                    {filteredDestinations.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name} ({n.building} · {n.floor})
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-(--line) bg-(--bg) p-3 text-xs font-medium text-(--ink) cursor-pointer">
                  <input
                    type="checkbox"
                    checked={accessibleOnly}
                    onChange={(e) => setAccessibleOnly(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-(--accent)"
                  />
                  <span>{t("navigation.accessibleToggle")}</span>
                </label>

                <Button
                  className="w-full"
                  disabled={routing || !sourceId || !destinationId}
                  onClick={() => void computeRoute()}
                >
                  {routing ? (
                    <>
                      <Spinner size="sm" />
                      <span>{t("navigation.findingRoute")}</span>
                    </>
                  ) : (
                    <>
                      <RouteIcon className="h-4 w-4" />
                      <span>{t("navigation.findRoute")}</span>
                    </>
                  )}
                </Button>
              </Card>

              {/* QR Anchor Card */}
              <Card className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-(--ink)">
                    <QrCode className="h-4 w-4 text-(--accent)" />
                    <span>{t("navigation.qrTitle")}</span>
                  </h2>
                  <Button
                    variant="ghost"
                    className="px-2.5 py-1 text-xs"
                    onClick={() => void handleNativeQrScan()}
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>{t("navigation.qrScan")}</span>
                  </Button>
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
                      className="rounded-lg border border-(--line) bg-(--bg) px-2.5 py-1 text-[11px] font-medium text-(--ink) hover:border-(--accent) hover:bg-(--accent-soft)/40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
                    >
                      {code}
                    </button>
                  ))}
                </div>

                {qrBanner && (
                  <p className="rounded-xl border border-[#22C55E]/30 bg-[color-mix(in_srgb,#16A34A_18%,transparent)] px-3 py-2 text-xs font-medium text-(--success-text)">
                    {qrBanner}
                  </p>
                )}
              </Card>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
