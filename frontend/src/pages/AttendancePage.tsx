import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Calculator, CheckSquare } from "lucide-react";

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
  badgeTone: "success" | "amber" | "danger" | "neutral";
  barColor: string;
  strokeColor: string;
  labelKey: string;
} {
  if (total === 0) {
    return {
      badgeTone: "neutral",
      barColor: "bg-(--muted)",
      strokeColor: "var(--muted)",
      labelKey: "attendance.noRecordsBadge",
    };
  }
  if (percent >= 75) {
    return {
      badgeTone: "success",
      barColor: "bg-[#16A34A]",
      strokeColor: "#16A34A",
      labelKey: "attendance.safeLabel",
    };
  }
  if (percent >= 65) {
    return {
      badgeTone: "amber",
      barColor: "bg-(--accent)",
      strokeColor: "var(--accent)",
      labelKey: "attendance.warningLabel",
    };
  }
  return {
    badgeTone: "danger",
    barColor: "bg-[#DC2626]",
    strokeColor: "#DC2626",
    labelKey: "attendance.criticalLabel",
  };
}

export function AttendancePage() {
  const { t } = useTranslation();
  const [data, setData] = useState<AttendanceMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Interactive Calculator state (Features 7 & 8)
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
      void runCalculation(String(sub.attended), String(sub.total), calcThreshold);
    }
  };

  const handleCalcSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runCalculation(calcAttended, calcTotal, calcThreshold);
  };

  const overall = data?.overall_percent ?? 0;
  const totalClasses = data?.total_classes ?? 0;
  const overallTone = getTone(overall, totalClasses);
  const ringRadius = 40;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset =
    totalClasses === 0
      ? ringCirc
      : ringCirc - (Math.min(100, overall) / 100) * ringCirc;

  const renderGuidance = (s: SubjectAttendance) => {
    if (s.total === 0) {
      return t("attendance.noRecordsYet");
    }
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
      <div className="space-y-5">
        <p className="text-sm text-(--ink-2)">
          {t("routes.attendance.subtitle")}
        </p>

        {loading && (
          <div className="space-y-4">
            <Card className="h-32 animate-pulse bg-(--tint)">
              <div className="h-full w-full" />
            </Card>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {[1, 2, 3, 4].map((n) => (
                <Card key={n} className="h-36 animate-pulse bg-(--tint)">
                  <div className="h-full w-full" />
                </Card>
              ))}
            </div>
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)]">
            <p className="text-sm font-medium text-(--danger-text)">{error}</p>
            <Button variant="ghost" onClick={() => void loadAttendance()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && data && (
          <>
            {data.low_attendance_alert && data.alerts.length > 0 && (
              <Card className="border-(--accent) bg-(--accent-soft)">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-(--accent)" />
                    <ul className="space-y-1 text-xs font-medium text-(--ink)">
                      {data.alerts.map((msg) => (
                        <li key={msg}>{msg}</li>
                      ))}
                    </ul>
                  </div>
                  <ListenButton text={data.alerts.join(". ")} />
                </div>
              </Card>
            )}

            {/* Overall Ring + Bar */}
            <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <svg className="h-24 w-24 shrink-0 -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--line)"
                    strokeWidth="10"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r={ringRadius}
                    fill="none"
                    stroke={overallTone.strokeColor}
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={ringCirc}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-(--muted)">
                      {t("attendance.overallTitle")}
                    </p>
                    <Badge tone={overallTone.badgeTone}>
                      {t(overallTone.labelKey)}
                    </Badge>
                  </div>
                  <p className="text-3xl font-bold text-(--ink)">
                    {totalClasses === 0 ? "—" : `${overall}%`}
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-(--ink-2)">
                    {totalClasses === 0
                      ? t("attendance.noRecordsYet")
                      : t("attendance.attendedOf", {
                          attended: data.total_attended,
                          total: data.total_classes,
                        })}
                  </p>
                  <p className="mt-1 text-xs text-(--muted)">
                    {t("attendance.targetNote")}
                  </p>
                </div>
              </div>
              <div className="w-full sm:w-56 space-y-1.5">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-(--tint-2)">
                  <div
                    className={`h-full rounded-full ${overallTone.barColor}`}
                    style={{
                      width: `${totalClasses === 0 ? 0 : Math.min(100, overall)}%`,
                    }}
                  />
                </div>
              </div>
            </Card>

            {/* Interactive Attendance Calculators (Features 7 & 8) */}
            <Card className="space-y-4">
              <div className="flex items-center gap-2">
                <Calculator className="h-4 w-4 text-(--accent)" />
                <h2 className="text-base font-semibold text-(--ink)">
                  {t("attendance.calcTitle")}
                </h2>
              </div>
              <p className="text-xs text-(--muted)">
                {t("attendance.calcSubtitle")}
              </p>

              <form
                onSubmit={handleCalcSubmit}
                className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
              >
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="calc-subject"
                    className="text-sm font-medium text-(--ink)"
                  >
                    {t("attendance.calcSubjectLabel")}
                  </label>
                  <select
                    id="calc-subject"
                    value={calcSubjectId}
                    onChange={(e) => handleSubjectPreset(e.target.value)}
                    className="rounded-xl border border-(--line) bg-(--surface) px-3 py-2.5 text-sm text-(--ink) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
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

                <Button type="submit" disabled={calcBusy} className="min-h-11">
                  {calcBusy ? <Spinner size="sm" /> : null}
                  <span>{t("attendance.calcBtn")}</span>
                </Button>
              </form>

              {calcError && (
                <p
                  role="alert"
                  className="rounded-xl border border-[#EF4444]/40 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)] px-3.5 py-2.5 text-xs font-medium text-(--danger-text)"
                >
                  {calcError}
                </p>
              )}

              {calcResult && (
                <div className="space-y-3 rounded-xl border border-(--line) bg-(--bg) p-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-lg bg-(--surface) p-3 border border-(--line)">
                      <p className="text-[11px] font-semibold uppercase text-(--muted)">
                        {t("attendance.calcCurrentLabel")}
                      </p>
                      <p className="mt-1 text-xl font-bold text-(--ink)">
                        {calcResult.total === 0 ? "—" : `${calcResult.percent}%`}
                      </p>
                    </div>
                    <div className="rounded-lg bg-(--surface) p-3 border border-(--line)">
                      <p className="text-[11px] font-semibold uppercase text-(--muted)">
                        {t("attendance.calcNeededLabel", {
                          pct: calcResult.threshold,
                        })}
                      </p>
                      <p className="mt-1 text-xl font-bold text-(--danger-text)">
                        {calcResult.classes_needed}
                      </p>
                    </div>
                    <div className="rounded-lg bg-(--surface) p-3 border border-(--line)">
                      <p className="text-[11px] font-semibold uppercase text-(--muted)">
                        {t("attendance.calcSafeSkipLabel", {
                          pct: calcResult.threshold,
                        })}
                      </p>
                      <p className="mt-1 text-xl font-bold text-(--success-text)">
                        {calcResult.safe_to_skip}
                      </p>
                    </div>
                  </div>
                  <p className="text-xs font-medium text-(--ink)">
                    {calcResult.message}
                  </p>
                </div>
              )}
            </Card>

            {/* Subject-wise Cards */}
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
                    <Card key={sub.course_id} className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-(--muted)">
                            {sub.course_code}
                          </p>
                          <h2 className="truncate text-base font-semibold text-(--ink)">
                            {sub.course_name}
                          </h2>
                        </div>
                        <Badge tone={tone.badgeTone}>
                          {t(tone.labelKey)}
                        </Badge>
                      </div>

                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-bold text-(--ink)">
                          {sub.total === 0 ? "—" : `${sub.percent}%`}
                        </span>
                        <span className="text-xs font-medium text-(--ink-2)">
                          {t("attendance.attendedOf", {
                            attended: sub.attended,
                            total: sub.total,
                          })}
                        </span>
                      </div>

                      <div className="h-2 w-full overflow-hidden rounded-full bg-(--tint-2)">
                        <div
                          className={`h-full rounded-full ${tone.barColor}`}
                          style={{
                            width: `${sub.total === 0 ? 0 : Math.min(100, sub.percent)}%`,
                          }}
                        />
                      </div>

                      <p
                        className={`text-xs font-medium ${
                          sub.total === 0
                            ? "text-(--muted)"
                            : sub.classes_needed_to_75 > 0
                              ? "text-(--danger-text)"
                              : "text-(--success-text)"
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
