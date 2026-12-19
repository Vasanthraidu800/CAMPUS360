import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Award,
  BarChart3,
  Calculator,
  CheckCircle2,
  CheckSquare,
  Clock,
  TrendingUp,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AppShell } from "../components/layout/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  ListenButton,
  Spinner,
} from "../components/ui";
import { api, ApiError } from "../services/api";
import type {
  AttendanceCalcResponse,
  AttendanceMeResponse,
  SubjectAttendance,
} from "../types/academics";

function getTone(
  percent: number,
  total: number
): {
  badgeTone: "success" | "orange" | "danger" | "neutral";
  barColor: string;
  hex: string;
  labelKey: string;
} {
  if (total === 0) {
    return {
      badgeTone: "neutral",
      barColor: "bg-[#94A3B8]",
      hex: "#94A3B8",
      labelKey: "attendance.noRecordsBadge",
    };
  }
  if (percent >= 75) {
    return {
      badgeTone: "success",
      barColor: "bg-[#059669]",
      hex: "#059669",
      labelKey: "attendance.safeLabel",
    };
  }
  if (percent >= 65) {
    return {
      badgeTone: "orange",
      barColor: "bg-[#EA580C]",
      hex: "#EA580C",
      labelKey: "attendance.warningLabel",
    };
  }
  return {
    badgeTone: "danger",
    barColor: "bg-[#DC2626]",
    hex: "#DC2626",
    labelKey: "attendance.criticalLabel",
  };
}

export function AttendancePage() {
  const { t } = useTranslation();
  const [data, setData] = useState<AttendanceMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Interactive Calculator state
  const [calcSubjectId, setCalcSubjectId] = useState("");
  const [calcAttended, setCalcAttended] = useState("0");
  const [calcTotal, setCalcTotal] = useState("0");
  const [calcThreshold, setCalcThreshold] = useState("75");
  const [calcResult, setCalcResult] = useState<AttendanceCalcResponse | null>(
    null
  );
  const [calcError, setCalcError] = useState<string | null>(null);
  const [calcBusy, setCalcBusy] = useState(false);

  const runCalculation = useCallback(
    async (attStr: string, totStr: string, thrStr: string) => {
      const att = Number(attStr);
      const tot = Number(totStr);
      const thr = Number(thrStr);
      if (
        !Number.isInteger(att) ||
        !Number.isInteger(tot) ||
        !Number.isInteger(thr)
      ) {
        setCalcError(t("attendance.calcIntegerError"));
        setCalcResult(null);
        return;
      }
      if (att < 0 || tot < 0) {
        setCalcError(t("attendance.calcNegativeError"));
        setCalcResult(null);
        return;
      }
      if (att > tot) {
        setCalcError(t("attendance.calcExceedsError"));
        setCalcResult(null);
        return;
      }
      if (thr < 1 || thr > 99) {
        setCalcError(t("attendance.calcThresholdError"));
        setCalcResult(null);
        return;
      }

      setCalcBusy(true);
      setCalcError(null);
      try {
        const res = await api.get<AttendanceCalcResponse>(
          `/api/attendance/calculate?attended=${att}&total=${tot}&threshold=${thr}`
        );
        setCalcResult(res);
      } catch (err) {
        setCalcError(
          err instanceof ApiError ? err.detail : t("attendance.loadError")
        );
        setCalcResult(null);
      } finally {
        setCalcBusy(false);
      }
    },
    [t]
  );

  const loadAttendance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<AttendanceMeResponse>("/api/attendance/me");
      setData(res);
      if (res.subjects.length > 0) {
        const first = res.subjects[0];
        setCalcSubjectId(first.course_id);
        setCalcAttended(String(first.attended));
        setCalcTotal(String(first.total));
        void runCalculation(String(first.attended), String(first.total), "75");
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : t("attendance.loadError")
      );
    } finally {
      setLoading(false);
    }
  }, [t, runCalculation]);

  useEffect(() => {
    void loadAttendance();
  }, [loadAttendance]);

  const handleSubjectPreset = (courseId: string) => {
    setCalcSubjectId(courseId);
    const sub = data?.subjects.find((s) => s.course_id === courseId);
    if (sub) {
      setCalcAttended(String(sub.attended));
      setCalcTotal(String(sub.total));
      void runCalculation(
        String(sub.attended),
        String(sub.total),
        calcThreshold
      );
    }
  };

  const handleCalcSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runCalculation(calcAttended, calcTotal, calcThreshold);
  };

  const overall = data?.overall_percent ?? 0;
  const totalClasses = data?.total_classes ?? 0;
  const totalAttended = data?.total_attended ?? 0;
  const totalMissed = Math.max(0, totalClasses - totalAttended);
  const overallTone = getTone(overall, totalClasses);

  // Real-data chart arrays derived strictly from API response
  const subjectChartData = useMemo(() => {
    if (!data) return [];
    return data.subjects
      .filter((s) => s.total > 0)
      .map((s) => ({
        code: s.course_code,
        name: s.course_name,
        percent: Number(s.percent.toFixed(1)),
        attended: s.attended,
        total: s.total,
        needed: s.classes_needed_to_75,
        skip: s.safe_to_skip,
        color: getTone(s.percent, s.total).hex,
      }));
  }, [data]);

  const radialData = useMemo(() => {
    if (totalClasses === 0) {
      return [{ name: "No data", value: 100, color: "#1E3A5F" }];
    }
    return [
      { name: "Present", value: totalAttended, color: overallTone.hex === "#94A3B8" ? "#F5B700" : overallTone.hex },
      { name: "Absent", value: totalMissed, color: "rgba(255,255,255,0.16)" },
    ];
  }, [totalClasses, totalAttended, totalMissed, overallTone.hex]);

  const compositionData = useMemo(
    () => [
      { name: "Attended", value: totalAttended, color: "#059669" },
      { name: "Missed", value: totalMissed, color: "#EA580C" },
    ],
    [totalAttended, totalMissed]
  );

  // Genuine insights computed strictly from available subjects
  const insights = useMemo(() => {
    const withData = (data?.subjects ?? []).filter((s) => s.total > 0);
    if (withData.length === 0) return null;
    const sorted = [...withData].sort((a, b) => b.percent - a.percent);
    const highest = sorted[0];
    const lowest = sorted[sorted.length - 1];
    const belowTarget = withData.filter((s) => s.classes_needed_to_75 > 0);
    return { highest, lowest, belowTarget };
  }, [data]);

  const renderGuidance = (s: SubjectAttendance) => {
    if (s.total === 0) return t("attendance.noRecordsYet");
    if (s.classes_needed_to_75 > 0) {
      return t("attendance.needClasses", { count: s.classes_needed_to_75 });
    }
    if (s.safe_to_skip > 0) {
      return t("attendance.canSkip", { count: s.safe_to_skip });
    }
    return t("attendance.noSkipBuffer");
  };

  return (
    <AppShell title={t("routes.attendance.title")}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm text-[#64748B]">
              {t("routes.attendance.subtitle")}
            </p>
          </div>
          {data && totalClasses > 0 && (
            <Badge tone={data.overall_low_attendance ? "orange" : "success"}>
              {data.overall_low_attendance
                ? "Action Required · Below Target"
                : "Eligible · On Track"}
            </Badge>
          )}
        </div>

        {loading && (
          <div className="space-y-5">
            <div className="skeleton h-44 w-full rounded-2xl" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="skeleton h-28 rounded-2xl" />
              ))}
            </div>
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="skeleton h-72 rounded-2xl lg:col-span-7" />
              <div className="skeleton h-72 rounded-2xl lg:col-span-5" />
            </div>
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#FECACA] bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
            <Button variant="ghost" onClick={() => void loadAttendance()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && data && (
          <>
            {/* Premium Deep Navy Overall Attendance Hero with Radial Gauge */}
            <div className="hero-navy relative overflow-hidden rounded-2xl p-6 shadow-[0_12px_36px_rgba(11,31,58,0.18)] sm:p-7">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[#F5B700]/12 blur-2xl"
              />
              <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
                <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
                  {/* Radial Gauge */}
                  <div className="relative h-32 w-32 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={radialData}
                          dataKey="value"
                          startAngle={90}
                          endAngle={-270}
                          innerRadius={44}
                          outerRadius={58}
                          stroke="none"
                          cornerRadius={totalClasses > 0 ? 8 : 0}
                        >
                          {radialData.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-2xl font-bold text-white">
                        {totalClasses === 0 ? "—" : `${overall}%`}
                      </span>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#93A8C7]">
                        Overall
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#F5B700]">
                        {t("attendance.overallTitle")}
                      </p>
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          totalClasses === 0
                            ? "bg-white/15 text-white"
                            : data.overall_low_attendance
                              ? "bg-[#EA580C]/25 text-[#FDBA74] border border-[#FB923C]/40"
                              : "bg-[#059669]/25 text-[#6EE7B7] border border-[#34D399]/40"
                        }`}
                      >
                        {totalClasses === 0
                          ? t("attendance.noRecordsBadge")
                          : data.overall_low_attendance
                            ? "Below Institutional Target"
                            : "Eligible for Examinations"}
                      </span>
                    </div>
                    <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                      {totalClasses === 0
                        ? t("attendance.noRecordsYet")
                        : `${totalAttended} Present · ${totalMissed} Absent`}
                    </h2>
                    <p className="text-xs text-[#CBD5E1] sm:text-sm">
                      {t("attendance.targetNote")}
                    </p>
                  </div>
                </div>

                {/* Progress summary */}
                <div className="w-full space-y-2.5 md:w-64">
                  <div className="flex items-center justify-between text-xs text-[#CBD5E1]">
                    <span>Progress to 75% goal</span>
                    <span className="font-bold text-white">
                      {totalClasses === 0 ? "0%" : `${overall}%`}
                    </span>
                  </div>
                  <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${totalClasses === 0 ? 0 : Math.min(100, overall)}%`,
                        backgroundColor:
                          overallTone.hex === "#94A3B8"
                            ? "#F5B700"
                            : overallTone.hex,
                      }}
                    />
                    <span
                      title="75% threshold"
                      aria-hidden="true"
                      className="absolute bottom-0 top-0 w-0.5 bg-[#F5B700]"
                      style={{ left: "75%" }}
                    />
                  </div>
                  {totalClasses > 0 && (
                    <p className="text-xs text-[#E2E8F0]">
                      {data.overall_classes_needed_to_75 > 0
                        ? `Attend ${data.overall_classes_needed_to_75} more consecutive class(es) to reach 75%.`
                        : data.overall_safe_to_skip > 0
                          ? `Safe buffer: you may miss up to ${data.overall_safe_to_skip} class(es).`
                          : t("attendance.noSkipBuffer")}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Warning / Positive Status Banner */}
            {data.low_attendance_alert && data.alerts.length > 0 ? (
              <Card className="border-[#FED7AA] bg-[#FFF7ED]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="icon-tile icon-tile-orange !h-9 !w-9">
                      <AlertTriangle className="h-4 w-4" />
                    </span>
                    <ul className="space-y-1 text-xs font-medium text-[#9A3412] sm:text-[13px]">
                      {data.alerts.map((msg) => (
                        <li key={msg}>{msg}</li>
                      ))}
                    </ul>
                  </div>
                  <ListenButton text={data.alerts.join(". ")} />
                </div>
              </Card>
            ) : (
              totalClasses > 0 && (
                <Card className="border-[#A7F3D0] bg-[#ECFDF5] py-3.5">
                  <div className="flex items-center gap-3 text-xs font-semibold text-[#065F46] sm:text-sm">
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-[#059669]" />
                    <span>
                      Your attendance meets the institutional eligibility requirement across all tracked courses.
                    </span>
                  </div>
                </Card>
              )
            )}

            {/* 4 Summary KPI Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="card-hover">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                    Total Classes
                  </span>
                  <span className="icon-tile icon-tile-navy !h-9 !w-9">
                    <Clock className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2.5 text-2xl font-bold text-[#0B1F3A]">
                  {totalClasses}
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  Across {data.subjects.length} course(s)
                </p>
              </Card>

              <Card className="card-hover">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                    Classes Attended
                  </span>
                  <span className="icon-tile icon-tile-emerald !h-9 !w-9">
                    <CheckSquare className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2.5 text-2xl font-bold text-[#059669]">
                  {totalAttended}
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  Marked present
                </p>
              </Card>

              <Card className="card-hover">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                    Classes Missed
                  </span>
                  <span className="icon-tile icon-tile-orange !h-9 !w-9">
                    <XCircle className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2.5 text-2xl font-bold text-[#EA580C]">
                  {totalMissed}
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  Recorded absences
                </p>
              </Card>

              <Card className="card-hover">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                    Overall Rate
                  </span>
                  <span className="icon-tile icon-tile-royal !h-9 !w-9">
                    <BarChart3 className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2.5 text-2xl font-bold text-[#0B1F3A]">
                  {totalClasses === 0 ? "—" : `${overall}%`}
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  {t("attendance.safeLabel")} target
                </p>
              </Card>
            </div>

            {/* Real-Data Charts Grid */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Subject-wise Attendance Bar Chart */}
              <Card className="flex flex-col space-y-4 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[#0B1F3A]">
                      Subject-wise Attendance
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      Comparison across enrolled subjects with 75% target marker
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-medium text-[#64748B]">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#059669]" />
                      ≥75%
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#EA580C]" />
                      65–74%
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#DC2626]" />
                      &lt;65%
                    </span>
                  </div>
                </div>

                {subjectChartData.length === 0 ? (
                  <EmptyState
                    icon={<BarChart3 className="h-5 w-5" />}
                    title="No subject chart data yet"
                    description="Attendance bars will appear automatically once classes are recorded."
                  />
                ) : (
                  <div className="h-[290px] w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={subjectChartData}
                        margin={{ top: 24, right: 12, left: -12, bottom: 4 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="#E2E8F0"
                        />
                        <XAxis
                          dataKey="code"
                          tick={{ fill: "#334155", fontSize: 12, fontWeight: 600 }}
                          axisLine={{ stroke: "#CBD5E1" }}
                          tickLine={false}
                        />
                        <YAxis
                          domain={[0, 100]}
                          tickFormatter={(v) => `${v}%`}
                          tick={{ fill: "#64748B", fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: "#F1F5F9" }}
                          contentStyle={{
                            borderRadius: "12px",
                            border: "1px solid #E2E8F0",
                            boxShadow: "0 10px 26px rgba(11,31,58,0.12)",
                            fontSize: "12px",
                          }}
                          formatter={(value: unknown, _name: unknown, item: { payload?: { attended?: number; total?: number; name?: string } }) => [
                            `${String(value)}% (${item.payload?.attended ?? 0}/${item.payload?.total ?? 0})`,
                            item.payload?.name ?? "Attendance",
                          ]}
                        />
                        <ReferenceLine
                          y={75}
                          stroke="#F5B700"
                          strokeWidth={2}
                          strokeDasharray="5 4"
                          label={{
                            value: "75% Target",
                            position: "insideTopRight",
                            fill: "#92400E",
                            fontSize: 11,
                            fontWeight: 700,
                          }}
                        />
                        <Bar dataKey="percent" radius={[8, 8, 0, 0]} maxBarSize={56}>
                          {subjectChartData.map((entry) => (
                            <Cell key={entry.code} fill={entry.color} />
                          ))}
                          <LabelList
                            dataKey="percent"
                            position="top"
                            formatter={(v: unknown) => `${String(v)}%`}
                            style={{
                              fill: "#0B1F3A",
                              fontSize: 11,
                              fontWeight: 700,
                            }}
                          />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Card>

              {/* Insights & Present vs Absent Composition */}
              <Card className="flex flex-col space-y-4 lg:col-span-5">
                <div>
                  <h2 className="text-base font-bold text-[#0B1F3A]">
                    Attendance Insights
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    Live highlights computed from your recorded classes
                  </p>
                </div>

                {totalClasses > 0 && (
                  <div className="flex items-center gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <div className="h-24 w-24 shrink-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={compositionData}
                            dataKey="value"
                            innerRadius={26}
                            outerRadius={42}
                            strokeWidth={2}
                            stroke="#F8FAFC"
                          >
                            {compositionData.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={{
                              borderRadius: "10px",
                              border: "1px solid #E2E8F0",
                              fontSize: "12px",
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#059669]" />
                        <span className="text-[#475569]">Attended:</span>
                        <span className="font-bold text-[#0B1F3A]">
                          {totalAttended} classes
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#EA580C]" />
                        <span className="text-[#475569]">Missed:</span>
                        <span className="font-bold text-[#0B1F3A]">
                          {totalMissed} classes
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {insights ? (
                  <div className="space-y-2.5">
                    <div className="flex items-start gap-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3">
                      <Award className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
                      <div className="min-w-0 text-xs">
                        <p className="font-bold text-[#065F46]">
                          Highest Attendance
                        </p>
                        <p className="truncate text-[#047857]">
                          {insights.highest.course_code} ·{" "}
                          {insights.highest.course_name} ({insights.highest.percent}%)
                        </p>
                      </div>
                    </div>

                    <div
                      className={`flex items-start gap-3 rounded-xl border p-3 ${
                        insights.belowTarget.length > 0
                          ? "border-[#FED7AA] bg-[#FFF7ED]"
                          : "border-[#BFDBFE] bg-[#EFF6FF]"
                      }`}
                    >
                      <AlertTriangle
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          insights.belowTarget.length > 0
                            ? "text-[#EA580C]"
                            : "text-[#1D4ED8]"
                        }`}
                      />
                      <div className="min-w-0 text-xs">
                        <p
                          className={`font-bold ${
                            insights.belowTarget.length > 0
                              ? "text-[#9A3412]"
                              : "text-[#1E40AF]"
                          }`}
                        >
                          {insights.belowTarget.length > 0
                            ? "Requires Attention"
                            : "All Subjects Above Target"}
                        </p>
                        <p
                          className={
                            insights.belowTarget.length > 0
                              ? "text-[#9A3412]"
                              : "text-[#1D4ED8]"
                          }
                        >
                          {insights.belowTarget.length > 0
                            ? `${insights.lowest.course_code} is at ${insights.lowest.percent}% — attend ${insights.lowest.classes_needed_to_75} consecutive class(es).`
                            : `Lowest subject is ${insights.lowest.course_code} at ${insights.lowest.percent}%.`}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B]">
                    Insights will appear once class attendance records are available.
                  </p>
                )}
              </Card>
            </div>

            {/* Honest Attendance Trend Empty State (no fabricated historical data) */}
            <Card className="border-dashed border-[#CBD5E1] bg-[#F8FAFC]">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <span className="icon-tile icon-tile-royal">
                  <TrendingUp className="h-5 w-5" />
                </span>
                <div className="space-y-0.5">
                  <h3 className="text-sm font-bold text-[#0B1F3A]">
                    Attendance Trend Over Time
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Historical date-wise trend data is not included in the current{" "}
                    <code className="rounded bg-white px-1.5 py-0.5 text-[11px] font-semibold text-[#0B1F3A] border border-[#E2E8F0]">
                      /api/attendance/me
                    </code>{" "}
                    response. Connect a time-series endpoint to display a live monthly line chart here — no estimated or fabricated values are shown.
                  </p>
                </div>
              </div>
            </Card>

            {/* Interactive Attendance Calculator */}
            <Card className="space-y-4">
              <div className="flex items-center gap-2.5">
                <span className="icon-tile icon-tile-gold !h-9 !w-9">
                  <Calculator className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-[#0B1F3A]">
                    {t("attendance.calcTitle")}
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    {t("attendance.calcSubtitle")}
                  </p>
                </div>
              </div>

              <form
                onSubmit={handleCalcSubmit}
                className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
              >
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="calc-subject"
                    className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                  >
                    {t("attendance.calcSubjectLabel")}
                  </label>
                  <select
                    id="calc-subject"
                    value={calcSubjectId}
                    onChange={(e) => handleSubjectPreset(e.target.value)}
                    className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0B1F3A] focus-visible:border-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/25"
                  >
                    <option value="">{t("attendance.calcCustom")}</option>
                    {data.subjects.map((s) => (
                      <option key={s.course_id} value={s.course_id}>
                        {s.course_code} ({s.attended}/{s.total})
                      </option>
                    ))}
                  </select>
                </div>

                <Input
                  label={t("attendance.calcAttendedLabel")}
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={calcAttended}
                  onChange={(e) => {
                    setCalcSubjectId("");
                    setCalcAttended(e.target.value);
                  }}
                />
                <Input
                  label={t("attendance.calcTotalLabel")}
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={calcTotal}
                  onChange={(e) => {
                    setCalcSubjectId("");
                    setCalcTotal(e.target.value);
                  }}
                />
                <Input
                  label={t("attendance.calcThresholdLabel")}
                  type="number"
                  min={1}
                  max={99}
                  step={1}
                  required
                  value={calcThreshold}
                  onChange={(e) => setCalcThreshold(e.target.value)}
                />

                <Button type="submit" disabled={calcBusy} className="min-h-[42px]">
                  {calcBusy ? <Spinner size="sm" /> : null}
                  <span>{t("attendance.calcBtn")}</span>
                </Button>
              </form>

              {calcError && (
                <p
                  role="alert"
                  className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#991B1B]"
                >
                  {calcError}
                </p>
              )}

              {calcResult && (
                <div className="space-y-3 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                        {t("attendance.calcCurrentLabel")}
                      </p>
                      <p className="mt-1 text-2xl font-bold text-[#0B1F3A]">
                        {calcResult.total === 0 ? "—" : `${calcResult.percent}%`}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                        {t("attendance.calcNeededLabel", {
                          pct: calcResult.threshold,
                        })}
                      </p>
                      <p className="mt-1 text-2xl font-bold text-[#DC2626]">
                        {calcResult.classes_needed}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                        {t("attendance.calcSafeSkipLabel", {
                          pct: calcResult.threshold,
                        })}
                      </p>
                      <p className="mt-1 text-2xl font-bold text-[#059669]">
                        {calcResult.safe_to_skip}
                      </p>
                    </div>
                  </div>
                  <p className="text-xs font-medium text-[#334155]">
                    {calcResult.message}
                  </p>
                </div>
              )}
            </Card>

            {/* Subject-wise Breakdown Cards */}
            {data.subjects.length === 0 ? (
              <EmptyState
                icon={<CheckSquare className="h-5 w-5" />}
                title={t("attendance.emptyTitle")}
                description={t("attendance.emptyDescription")}
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {data.subjects.map((sub) => {
                  const tone = getTone(sub.percent, sub.total);
                  return (
                    <Card key={sub.course_id} className="card-hover space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Badge tone="navy">{sub.course_code}</Badge>
                          <h2 className="mt-1.5 truncate text-base font-bold text-[#0B1F3A]">
                            {sub.course_name}
                          </h2>
                        </div>
                        <Badge tone={tone.badgeTone}>
                          {t(tone.labelKey)}
                        </Badge>
                      </div>

                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-bold text-[#0B1F3A]">
                          {sub.total === 0 ? "—" : `${sub.percent}%`}
                        </span>
                        <span className="text-xs font-medium text-[#64748B]">
                          {t("attendance.attendedOf", {
                            attended: sub.attended,
                            total: sub.total,
                          })}
                        </span>
                      </div>

                      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${tone.barColor}`}
                          style={{
                            width: `${sub.total === 0 ? 0 : Math.min(100, sub.percent)}%`,
                          }}
                        />
                        <span
                          aria-hidden="true"
                          className="absolute bottom-0 top-0 w-0.5 bg-[#0B1F3A]/40"
                          style={{ left: "75%" }}
                        />
                      </div>

                      <p
                        className={`text-xs font-semibold ${
                          sub.total === 0
                            ? "text-[#64748B]"
                            : sub.classes_needed_to_75 > 0
                              ? "text-[#DC2626]"
                              : "text-[#059669]"
                        }`}
                      >
                        {renderGuidance(sub)}
                      </p>
                    </Card>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
