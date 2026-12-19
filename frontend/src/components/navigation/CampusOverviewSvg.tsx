import { useId, useMemo } from "react";
import { useTranslation } from "react-i18next";

import type { BuildingSummary, NavNode } from "../../types/navigation";

interface CampusOverviewSvgProps {
  buildings: BuildingSummary[];
  routePath: string[];
  nodeMap: Map<string, NavNode>;
  sourceId: string;
  destinationId: string;
  activeBuildingId: string;
  onSelectBuilding: (building: BuildingSummary) => void;
}

interface PlacedBuilding {
  building: BuildingSummary;
  x: number;
  y: number;
  w: number;
  h: number;
}

// Clean architectural slot positions mirroring the Figma Campus Map layout
const BUILDING_SLOTS: { x: number; y: number; w: number; h: number }[] = [
  { x: 16, y: 45, w: 23, h: 17 }, // Mid-left (origin side)
  { x: 54, y: 31, w: 24, h: 18 }, // Upper-center-right (featured destination side)
  { x: 28, y: 12, w: 22, h: 14 }, // Top-center
  { x: 76, y: 69, w: 20, h: 15 }, // Lower-right
  { x: 12, y: 71, w: 21, h: 15 }, // Lower-left
  { x: 82, y: 27, w: 15, h: 14 }, // Mid-far-right
];

// Decorative context blocks (unlabeled) matching Figma's surrounding architectural rhythm
const CONTEXT_BLOCKS: { x: number; y: number; w: number; h: number }[] = [
  { x: 8, y: 14, w: 14, h: 11 },
  { x: 64, y: 12, w: 15, h: 11 },
  { x: 83, y: 32, w: 15, h: 12 },
  { x: 69, y: 55, w: 10, h: 7 },
  { x: 85, y: 55, w: 11, h: 7 },
  { x: 46, y: 73, w: 15, h: 14 },
  { x: 74, y: 73, w: 20, h: 14 },
  { x: 10, y: 73, w: 18, h: 14 },
];

// Soft mint foliage clusters placed strictly in lawn margins
const TREE_CLUSTERS: [number, number, number][] = [
  [12, 34, 1.0],
  [15, 36, 0.85],
  [18, 33, 0.7],
  [44, 34, 0.9],
  [47, 36, 0.75],
  [41, 37, 0.65],
  [54, 14, 0.95],
  [58, 12, 0.7],
  [85, 16, 0.9],
  [88, 19, 0.75],
  [82, 21, 0.65],
  [56, 60, 0.85],
  [59, 63, 0.7],
  [61, 59, 0.6],
  [36, 76, 0.8],
  [39, 79, 0.65],
  [34, 83, 0.7],
  [66, 86, 0.8],
  [69, 84, 0.65],
  [89, 88, 0.75],
  [93, 86, 0.6],
  [5, 58, 0.75],
  [7, 62, 0.6],
  [28, 63, 0.85],
  [31, 66, 0.65],
];

function buildOrthogonalPath(points: { x: number; y: number }[]): string {
  if (points.length < 2) return "";
  const segs: string[] = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    // Horizontal then vertical, or stair-stepped midpoint for a crisp campus walkway feel
    const midX = Number(((prev.x + curr.x) / 2).toFixed(1));
    segs.push(`L ${midX} ${prev.y}`);
    segs.push(`L ${midX} ${curr.y}`);
    segs.push(`L ${curr.x} ${curr.y}`);
  }
  return segs.join(" ");
}

export function CampusOverviewSvg({
  buildings,
  routePath,
  nodeMap,
  sourceId,
  destinationId,
  activeBuildingId,
  onSelectBuilding,
}: CampusOverviewSvgProps) {
  const { t } = useTranslation();
  const descId = useId();

  const placed = useMemo<PlacedBuilding[]>(() => {
    return buildings.map((building, idx) => {
      const slot = BUILDING_SLOTS[idx % BUILDING_SLOTS.length];
      return {
        building,
        ...slot,
      };
    });
  }, [buildings]);

  const placedByName = useMemo(
    () => new Map(placed.map((pb) => [pb.building.name, pb])),
    [placed]
  );

  // Filter decorative unlabeled context blocks so none overlap real buildings
  const visibleContextBlocks = useMemo(() => {
    return CONTEXT_BLOCKS.filter((cb) => {
      return !placed.some((pb) => {
        const pad = 4;
        return !(
          cb.x + cb.w + pad < pb.x ||
          cb.x > pb.x + pb.w + pad ||
          cb.y + cb.h + pad < pb.y ||
          cb.y > pb.y + pb.h + pad
        );
      });
    });
  }, [placed]);

  const sourceNode = nodeMap.get(sourceId);
  const destNode = nodeMap.get(destinationId);

  const sourceBuildingName = sourceNode?.building ?? buildings[0]?.name ?? "";
  const destBuildingName = destNode?.building ?? buildings[buildings.length - 1]?.name ?? "";

  // Determine ordered buildings touched by routePath
  const routeBuildingPoints = useMemo(() => {
    const orderedNames: string[] = [];
    if (routePath.length > 0) {
      for (const nid of routePath) {
        const n = nodeMap.get(nid);
        if (n && placedByName.has(n.building)) {
          if (orderedNames[orderedNames.length - 1] !== n.building) {
            orderedNames.push(n.building);
          }
        }
      }
    } else if (sourceBuildingName && destBuildingName && placedByName.has(sourceBuildingName) && placedByName.has(destBuildingName)) {
      orderedNames.push(sourceBuildingName);
      if (destBuildingName !== sourceBuildingName) orderedNames.push(destBuildingName);
    }

    const pts: { x: number; y: number }[] = [];
    if (orderedNames.length === 1) {
      const b = placedByName.get(orderedNames[0])!;
      pts.push({ x: b.x + b.w * 0.3, y: b.y + b.h * 0.72 });
      pts.push({ x: b.x + b.w * 0.7, y: b.y + b.h * 0.38 });
      return pts;
    }

    orderedNames.forEach((name, idx) => {
      const b = placedByName.get(name)!;
      if (idx === 0) {
        pts.push({ x: b.x + b.w * 0.52, y: b.y + b.h * 0.78 });
      } else if (idx === orderedNames.length - 1) {
        pts.push({ x: b.x + b.w * 0.5, y: b.y + b.h * 0.52 });
      } else {
        pts.push({ x: b.x + b.w * 0.5, y: b.y + b.h * 0.5 });
      }
    });
    return pts;
  }, [routePath, nodeMap, placedByName, sourceBuildingName, destBuildingName]);

  const routeSvgPath = useMemo(() => {
    if (routePath.length === 0 || routeBuildingPoints.length < 2) return "";
    // Build a clean street-aligned orthogonal path matching Figma's dashed route style
    const start = routeBuildingPoints[0];
    const end = routeBuildingPoints[routeBuildingPoints.length - 1];
    if (routeBuildingPoints.length === 2) {
      const walkwayY = Math.max(start.y, end.y) > 54 ? 56 : Math.round((start.y + end.y) / 2);
      const midX = Number(((start.x + end.x) / 2).toFixed(1));
      if (Math.abs(start.y - end.y) < 10) {
        return buildOrthogonalPath([start, end]);
      }
      return [
        `M ${start.x} ${start.y}`,
        `L ${start.x} ${walkwayY}`,
        `L ${midX} ${walkwayY}`,
        `L ${midX} ${end.y + 4}`,
        `L ${end.x} ${end.y + 4}`,
        `L ${end.x} ${end.y}`,
      ].join(" ");
    }
    return buildOrthogonalPath(routeBuildingPoints);
  }, [routePath.length, routeBuildingPoints]);

  const startPt = routeBuildingPoints[0];
  const endPt = routeBuildingPoints[routeBuildingPoints.length - 1];

  return (
    <svg
      viewBox="0 0 100 92"
      role="img"
      aria-label={t("navigation.campusOverviewAria", { defaultValue: "Campus overview map" })}
      aria-describedby={descId}
      className="h-full w-full select-none"
      preserveAspectRatio="xMidYMid slice"
    >
      <desc id={descId}>
        {t("navigation.campusOverviewDesc", {
          defaultValue: "Interactive overview of campus buildings and active walking route.",
        })}
      </desc>

      {/* Landscaped campus lawn base */}
      <rect x="-10" y="-10" width="120" height="112" fill="#E6F5EC" />

      {/* Subtle architectural road & walkway grid */}
      <g stroke="#DFE4EE" strokeWidth="0.35">
        {/* Horizontal avenues */}
        <rect x="-8" y="6" width="116" height="3.2" fill="#FFFFFF" />
        <rect x="-8" y="28" width="116" height="3.0" fill="#FFFFFF" />
        <rect x="-8" y="54" width="116" height="3.2" fill="#FFFFFF" />
        <rect x="-8" y="68" width="116" height="2.4" fill="#FFFFFF" />

        {/* Vertical avenues */}
        <rect x="4" y="-8" width="3.0" height="108" fill="#FFFFFF" />
        <rect x="24" y="-8" width="2.6" height="108" fill="#FFFFFF" />
        <rect x="44" y="-8" width="3.2" height="108" fill="#FFFFFF" />
        <rect x="65" y="-8" width="2.8" height="108" fill="#FFFFFF" />
        <rect x="81" y="-8" width="2.6" height="108" fill="#FFFFFF" />

        {/* Diagonal pedestrian cut-through path */}
        <line x1="25" y1="29" x2="45" y2="55" stroke="#FFFFFF" strokeWidth="3.2" />
        <line x1="25" y1="29" x2="45" y2="55" stroke="#E2E6F0" strokeWidth="0.35" strokeDasharray="none" opacity="0.5" />
      </g>

      {/* Seamless white intersection cleanups */}
      <g fill="#FFFFFF">
        <rect x="4" y="6" width="3.2" height="3.2" />
        <rect x="24" y="28" width="2.8" height="3.0" />
        <rect x="44" y="28" width="3.4" height="3.2" />
        <rect x="65" y="28" width="3.0" height="3.2" />
        <rect x="44" y="54" width="3.4" height="3.2" />
        <rect x="65" y="54" width="3.0" height="3.2" />
      </g>

      {/* Soft green trees / shrubs */}
      <g opacity="0.72">
        {TREE_CLUSTERS.map(([cx, cy, r], i) => (
          <circle key={i} cx={cx} cy={cy} r={r} fill={i % 2 === 0 ? "#B7E6CC" : "#A2DCBE"} />
        ))}
      </g>

      {/* Scenic Campus Pond */}
      <g>
        <ellipse cx="22" cy="64" rx="8.8" ry="4.6" fill="#C4E9F7" stroke="#85CBE8" strokeWidth="0.4" />
        <ellipse cx="20.5" cy="63.3" rx="5.2" ry="2.2" fill="#D8F2FB" opacity="0.7" />
        <text
          x="18.2"
          y="64.5"
          fontSize="1.65"
          fontWeight="600"
          fill="#2B7FA3"
          textAnchor="middle"
        >
          Campus Pond
        </text>
      </g>

      {/* Subtle walkway labels */}
      <text
        x="35.5"
        y="27"
        fontSize="1.45"
        fontWeight="600"
        letterSpacing="0.16"
        fill="#7E829C"
        textAnchor="middle"
      >
        LIBRARY WALK
      </text>
      <text
        x="56"
        y="53.1"
        fontSize="1.45"
        fontWeight="600"
        letterSpacing="0.16"
        fill="#7E829C"
        textAnchor="middle"
      >
        CENTRAL QUAD
      </text>

      {/* Unlabeled context wing blocks for architectural balance */}
      {visibleContextBlocks.map((cb, idx) => (
        <g key={`ctx-${idx}`}>
          <rect
            x={cb.x + 0.4}
            y={cb.y + 0.7}
            width={cb.w}
            height={cb.h}
            rx={1.4}
            fill="#C7CBD9"
            opacity="0.35"
          />
          <rect
            x={cb.x}
            y={cb.y}
            width={cb.w}
            height={cb.h}
            rx={1.4}
            fill="#EFEFF7"
            stroke="#C7C8DA"
            strokeWidth="0.35"
          />
        </g>
      ))}

      {/* Real campus buildings from API */}
      {placed.map(({ building, x, y, w, h }) => {
        const isDest = building.name === destBuildingName;
        const isSource = building.name === sourceBuildingName;
        const isActive = building.id === activeBuildingId;
        const highlight = isDest || (routePath.length === 0 && isActive);

        const fill = highlight ? "#DBEAFE" : "#EFEFF8";
        const stroke = highlight ? "#1D4ED8" : isSource ? "#9CA3C8" : "#C4C6DA";
        const strokeWidth = highlight ? 0.65 : 0.4;
        const labelColor = highlight ? "#1E40AF" : "#35395C";

        return (
          <g
            key={building.id}
            role="button"
            tabIndex={0}
            aria-label={`${building.name} (${building.floors.join(", ")})`}
            onClick={() => onSelectBuilding(building)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectBuilding(building);
              }
            }}
            className="cursor-pointer focus:outline-none"
          >
            {/* Soft elevation shadow */}
            <rect
              x={x + 0.4}
              y={y + 0.9}
              width={w}
              height={h}
              rx={1.8}
              fill={highlight ? "#1D4ED8" : "#0B1F3A"}
              opacity={highlight ? 0.16 : 0.08}
            />
            {/* Main building footprint */}
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              rx={1.8}
              fill={fill}
              stroke={stroke}
              strokeWidth={strokeWidth}
            />
            {/* Subtle interior architectural courtyard linework */}
            <line
              x1={x + 2.5}
              y1={y + h - 3.6}
              x2={x + w - 2.5}
              y2={y + h - 3.6}
              stroke={highlight ? "#A69CF7" : "#C9CBD9"}
              strokeWidth="0.3"
            />
            {/* Building name */}
            <text
              x={x + w / 2}
              y={y + h * 0.43}
              textAnchor="middle"
              fontSize={w > 20 ? "2.45" : "2.05"}
              fontWeight={highlight ? "700" : "600"}
              fill={labelColor}
            >
              {building.name.length > 20 ? `${building.name.slice(0, 18)}…` : building.name}
            </text>
            {/* Floor count subtle tag */}
            <text
              x={x + w / 2}
              y={y + h - 1.5}
              textAnchor="middle"
              fontSize="1.5"
              fontWeight="500"
              fill={highlight ? "#1D4ED8" : "#64748B"}
            >
              {building.floors.join(" · ")}
            </text>
          </g>
        );
      })}

      {/* Active dashed indigo walking route */}
      {routeSvgPath && (
        <g>
          {/* White halo casing for contrast over lawn & buildings */}
          <path
            d={routeSvgPath}
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={routeSvgPath}
            fill="none"
            stroke="#1D4ED8"
            strokeWidth="1.0"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="1.8 1.4"
          />
        </g>
      )}

      {/* Origin blue dot marker */}
      {routePath.length > 0 && startPt && (
        <g>
          <circle cx={startPt.x} cy={startPt.y} r={2.3} fill="#3B82F6" opacity="0.2" />
          <circle cx={startPt.x} cy={startPt.y} r={1.35} fill="#3B82F6" stroke="#FFFFFF" strokeWidth="0.55" />
        </g>
      )}

      {/* Destination prominent indigo bullseye pin */}
      {routePath.length > 0 && endPt && (
        <g>
          <circle cx={endPt.x} cy={endPt.y} r={3.2} fill="#1D4ED8" opacity="0.18" />
          <circle cx={endPt.x} cy={endPt.y} r={2.1} fill="#1D4ED8" stroke="#FFFFFF" strokeWidth="0.65" />
          <circle cx={endPt.x} cy={endPt.y} r={0.75} fill="#FFFFFF" />
        </g>
      )}
    </svg>
  );
}
