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
          ? "border-[#EF4444]/40 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)]"
          : entry.status === "changed"
            ? "border-(--line-strong) bg-(--accent-soft)"
            : "border-(--line) bg-(--bg)"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-bold text-(--ink)">
          {entry.start_time}–{entry.end_time}
        </span>
        {entry.status !== "scheduled" && (
          <Badge tone={statusTone(entry.status)}>
            {t(`timetable.status.${entry.status}`)}
          </Badge>
        )}
      </div>
      <p className="text-sm font-semibold text-(--ink)">
        {entry.course_code} · {entry.course_name}
      </p>
      <p className="text-xs text-(--ink-2)">{entry.faculty_name}</p>
      <p className="text-xs text-(--muted)">
        {entry.room_name || entry.room_node_id}
        {entry.room_building && entry.room_floor
          ? ` (${entry.room_building} · ${entry.room_floor})`
          : ""}
      </p>
      {entry.navigable !== false && (
        <Link
          to={`/navigation?destination=${encodeURIComponent(entry.room_node_id)}`}
          className="inline-flex items-center gap-1 text-xs font-semibold text-(--ink) underline hover:text-(--ink-2)"
        >
          <Compass className="h-3.5 w-3.5 text-(--accent)" />
          <span>{t("timetable.navigateRoom")}</span>
        </Link>
      )}
    </div>
  );

  return (
    <AppShell title={t("routes.timetable.title")}>
      <div className="space-y-5">
        <p className="text-sm text-(--ink-2)">
          {t("routes.timetable.subtitle")}
        </p>

        {loading && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <Card key={n} className="h-48 animate-pulse bg-(--tint)">
                <div className="h-full w-full" />
              </Card>
            ))}
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)]">
            <p className="text-sm font-medium text-(--danger-text)">{error}</p>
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
              <Card className="border-(--line) bg-(--bg) py-3 text-xs font-medium text-(--ink-2)">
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
                          ? "border-(--line-strong) bg-(--solid) text-white"
                          : "border-(--line) bg-(--surface) text-(--ink)"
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
                  <h2 className="text-base font-semibold text-(--ink)">
                    {t(`timetable.days.${selectedDay}`)}
                  </h2>
                  {selectedDay === today && (
                    <Badge tone="amber">{t("timetable.todayBadge")}</Badge>
                  )}
                </div>
                {byDay(selectedDay).length === 0 ? (
                  <p className="text-xs text-(--muted)">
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
                      isToday ? "border-(--accent) ring-1 ring-(--line-strong)" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between border-b border-(--line) pb-2">
                      <h2 className="text-sm font-bold text-(--ink)">
                        {t(`timetable.days.${day}`)}
                      </h2>
                      {isToday && (
                        <Badge tone="amber">{t("timetable.todayBadge")}</Badge>
                      )}
                    </div>
                    {dayEntries.length === 0 ? (
                      <p className="text-xs text-(--muted)">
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
