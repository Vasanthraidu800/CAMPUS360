import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Calendar, Compass } from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { Badge, Button, Card, EmptyState } from "../components/ui";
import { api, ApiError } from "../services/api";
import type { TimetableEntry, TimetableStatus } from "../types/academics";
import {
  getTodayDay,
  getTodayShortDay,
  WEEK_DAYS,
  type DayShort,
} from "../utils/date";

function statusTone(status: TimetableStatus): "neutral" | "amber" | "danger" {
  if (status === "changed") return "amber";
  if (status === "cancelled") return "danger";
  return "neutral";
}

export function TimetablePage() {
  const { t } = useTranslation();
  const todayFull = getTodayDay();
  const today = getTodayShortDay();
  const [selectedDay, setSelectedDay] = useState<DayShort>(today ?? "Mon");
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTimetable = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<TimetableEntry[]>("/api/timetable/me");
      setEntries(data);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : t("timetable.loadError")
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadTimetable();
  }, [loadTimetable]);

  const byDay = (day: DayShort) =>
    entries
      .filter((e) => e.day_of_week === day)
      .sort((a, b) => a.start_time.localeCompare(b.start_time));

  const renderEntry = (entry: TimetableEntry) => (
    <div
      key={entry.id}
      className={`rounded-xl border p-3 space-y-1.5 ${
        entry.status === "cancelled"
          ? "border-[#EF4444]/40 bg-[#FEF2F2]"
          : entry.status === "changed"
            ? "border-[#F5D98B]/60 bg-[#FFFBEB]"
            : "border-[#E4E2F5] bg-[#F7F7FC]"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-bold text-[#202344]">
          {entry.start_time}–{entry.end_time}
        </span>
        {entry.status !== "scheduled" && (
          <Badge tone={statusTone(entry.status)}>
            {t(`timetable.status.${entry.status}`)}
          </Badge>
        )}
      </div>
      <p className="text-sm font-semibold text-[#202344]">
        {entry.course_code} · {entry.course_name}
      </p>
      <p className="text-xs text-[#5B5E7A]">{entry.faculty_name}</p>
      <p className="text-xs text-[#6B6E8A]">
        {entry.room_name || entry.room_node_id}
        {entry.room_building && entry.room_floor
          ? ` (${entry.room_building} · ${entry.room_floor})`
          : ""}
      </p>
      {entry.navigable !== false && (
        <Link
          to={`/navigation?destination=${encodeURIComponent(entry.room_node_id)}`}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#202344] underline hover:text-[#4338CA]"
        >
          <Compass className="h-3.5 w-3.5 text-[#5146E5]" />
          <span>{t("timetable.navigateRoom")}</span>
        </Link>
      )}
    </div>
  );

  return (
    <AppShell title={t("routes.timetable.title")}>
      <div className="space-y-5">
        <p className="text-sm text-[#5B5E7A]">
          {t("routes.timetable.subtitle")}
        </p>

        {loading && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <Card key={n} className="h-48 animate-pulse bg-[#F1F0FA]">
                <div className="h-full w-full" />
              </Card>
            ))}
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
            <Button variant="ghost" onClick={() => void loadTimetable()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && entries.length === 0 && (
          <EmptyState
            icon={<Calendar className="h-5 w-5" />}
            title={t("timetable.emptyTitle")}
            description={t("timetable.emptyDescription")}
          />
        )}

        {!loading && !error && entries.length > 0 && (
          <>
            {todayFull === "Sun" && (
              <Card className="border-[#E4E2F5] bg-[#F7F7FC] py-3 text-xs font-medium text-[#5B5E7A]">
                {t("studentDash.sundayNoClasses")}
              </Card>
            )}
            {/* Mobile Day-Selector List (<768px) */}
            <div className="space-y-4 md:hidden">
              <div className="flex flex-wrap gap-1.5">
                {WEEK_DAYS.map((day) => {
                  const active = day === selectedDay;
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => setSelectedDay(day)}
                      className={`min-h-10 rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        active
                          ? "border-[#5146E5] bg-[#5146E5] text-white shadow-[0_4px_14px_rgba(81,70,229,0.25)]"
                          : "border-[#E4E2F5] bg-white text-[#202344]"
                      }`}
                    >
                      {t(`timetable.daysShort.${day}`)}
                      {day === today ? ` · ${t("timetable.todayBadge")}` : ""}
                    </button>
                  );
                })}
              </div>

              <Card className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[#202344]">
                    {t(`timetable.days.${selectedDay}`)}
                  </h2>
                  {selectedDay === today && (
                    <Badge tone="amber">{t("timetable.todayBadge")}</Badge>
                  )}
                </div>
                {byDay(selectedDay).length === 0 ? (
                  <p className="text-xs text-[#6B6E8A]">
                    {t("timetable.noClassesDay")}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {byDay(selectedDay).map(renderEntry)}
                  </div>
                )}
              </Card>
            </div>

            {/* Desktop Mon-Sat Week Grid (>=768px) */}
            <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {WEEK_DAYS.map((day) => {
                const dayEntries = byDay(day);
                const isToday = day === today;
                return (
                  <Card
                    key={day}
                    className={`space-y-3 ${
                      isToday ? "border-[#F5D98B] ring-1 ring-[#5146E5]/40" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between border-b border-[#E4E2F5] pb-2">
                      <h2 className="text-sm font-bold text-[#202344]">
                        {t(`timetable.days.${day}`)}
                      </h2>
                      {isToday && (
                        <Badge tone="amber">{t("timetable.todayBadge")}</Badge>
                      )}
                    </div>
                    {dayEntries.length === 0 ? (
                      <p className="text-xs text-[#6B6E8A]">
                        {t("timetable.noClassesDay")}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {dayEntries.map(renderEntry)}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
