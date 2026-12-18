import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, CheckSquare } from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { Badge, Button, Card, EmptyState, ListenButton } from "../components/ui";
import { api, ApiError } from "../services/api";
import type { AttendanceMeResponse, SubjectAttendance } from "../types/academics";

function getTone(percent: number): {
  badgeTone: "success" | "amber" | "danger";
  barColor: string;
  labelKey: string;
} {
  if (percent >= 75) {
    return {
      badgeTone: "success",
      barColor: "bg-[#16A34A]",
      labelKey: "attendance.safeLabel",
    };
  }
  if (percent >= 65) {
    return {
      badgeTone: "amber",
      barColor: "bg-[#F59E0B]",
      labelKey: "attendance.warningLabel",
    };
  }
  return {
    badgeTone: "danger",
    barColor: "bg-[#DC2626]",
    labelKey: "attendance.criticalLabel",
  };
}

export function AttendancePage() {
  const { t } = useTranslation();
  const [data, setData] = useState<AttendanceMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAttendance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<AttendanceMeResponse>("/api/attendance/me");
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : t("attendance.loadError")
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadAttendance();
  }, [loadAttendance]);

  const overall = data?.overall_percent ?? 0;
  const ringRadius = 40;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc - (Math.min(100, overall) / 100) * ringCirc;

  const renderGuidance = (s: SubjectAttendance) => {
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
        <p className="text-sm text-[#334155]">
          {t("routes.attendance.subtitle")}
        </p>

        {loading && (
          <div className="space-y-4">
            <Card className="h-32 animate-pulse bg-[#0B1F3A]/5">
              <div className="h-full w-full" />
            </Card>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {[1, 2, 3, 4].map((n) => (
                <Card key={n} className="h-36 animate-pulse bg-[#0B1F3A]/5">
                  <div className="h-full w-full" />
                </Card>
              ))}
            </div>
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
            <Button variant="ghost" onClick={() => void loadAttendance()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && data && (
          <>
            {data.low_attendance_alert && data.alerts.length > 0 && (
              <Card className="border-[#F59E0B] bg-[#FFFBEB]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]" />
                    <ul className="space-y-1 text-xs font-medium text-[#78350F]">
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
                    stroke="#E2E8F0"
                    strokeWidth="10"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r={ringRadius}
                    fill="none"
                    stroke={overall >= 75 ? "#16A34A" : overall >= 65 ? "#F59E0B" : "#DC2626"}
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={ringCirc}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#475569]">
                    {t("attendance.overallTitle")}
                  </p>
                  <p className="text-3xl font-bold text-[#0B1F3A]">{overall}%</p>
                  <p className="mt-1 text-xs text-[#334155]">
                    {t("attendance.targetNote")}
                  </p>
                </div>
              </div>
              <div className="w-full sm:w-56 space-y-1.5">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#0B1F3A]/10">
                  <div
                    className={`h-full rounded-full ${getTone(overall).barColor}`}
                    style={{ width: `${Math.min(100, overall)}%` }}
                  />
                </div>
              </div>
            </Card>

            {data.subjects.length === 0 ? (
              <EmptyState
                icon={<CheckSquare className="h-5 w-5" />}
                title={t("attendance.emptyTitle")}
                description={t("attendance.emptyDescription")}
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {data.subjects.map((sub) => {
                  const tone = getTone(sub.percent);
                  return (
                    <Card key={sub.course_id} className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#475569]">
                            {sub.course_code}
                          </p>
                          <h2 className="truncate text-base font-semibold text-[#0B1F3A]">
                            {sub.course_name}
                          </h2>
                        </div>
                        <Badge tone={tone.badgeTone}>
                          {t(tone.labelKey)}
                        </Badge>
                      </div>

                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-bold text-[#0B1F3A]">
                          {sub.percent}%
                        </span>
                        <span className="text-xs font-medium text-[#334155]">
                          {t("attendance.attendedOf", {
                            attended: sub.attended,
                            total: sub.total,
                          })}
                        </span>
                      </div>

                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#0B1F3A]/10">
                        <div
                          className={`h-full rounded-full ${tone.barColor}`}
                          style={{ width: `${Math.min(100, sub.percent)}%` }}
                        />
                      </div>

                      <p
                        className={`text-xs font-medium ${
                          sub.classes_needed_to_75 > 0
                            ? "text-[#991B1B]"
                            : "text-[#166534]"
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
