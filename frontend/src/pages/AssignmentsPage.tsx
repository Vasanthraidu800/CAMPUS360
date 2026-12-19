import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CalendarClock,
  CheckCircle2,
  Circle,
  ClipboardList,
  Clock,
  User as UserIcon,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Spinner,
  useToast,
} from "../components/ui";
import { api, ApiError } from "../services/api";
import type { AssignmentItem } from "../types/academics";
import {
  formatDateTime,
  getDeadlineInfo,
  type DeadlineKind,
} from "../utils/date";

type StatusFilter = "all" | "pending" | "overdue" | "due_today" | "completed";

export function AssignmentsPage() {
  const { t } = useTranslation();
  const { showToast } = useToast();

  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [courseFilter, setCourseFilter] = useState<string>("__all__");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<AssignmentItem[]>("/api/assignments");
      const sorted = [...data].sort(
        (a, b) =>
          new Date(a.deadline).getTime() - new Date(b.deadline).getTime()
      );
      setAssignments(sorted);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : t("assignmentsPage.loadError")
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadAssignments();
  }, [loadAssignments]);

  const enriched = useMemo(
    () =>
      assignments.map((a) => ({
        item: a,
        info: getDeadlineInfo(a.deadline, a.is_completed),
      })),
    [assignments]
  );

  const courses = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of assignments) {
      map.set(a.course_id, `${a.course_code} · ${a.course_name}`);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [assignments]);

  const stats = useMemo(() => {
    let completed = 0;
    let overdue = 0;
    let pending = 0;
    for (const { item, info } of enriched) {
      if (item.is_completed) completed += 1;
      else {
        pending += 1;
        if (info.kind === "overdue") overdue += 1;
      }
    }
    return { total: enriched.length, pending, overdue, completed };
  }, [enriched]);

  const filtered = useMemo(() => {
    return enriched.filter(({ item, info }) => {
      if (courseFilter !== "__all__" && item.course_id !== courseFilter) {
        return false;
      }
      if (statusFilter === "completed") return item.is_completed;
      if (statusFilter === "pending") return !item.is_completed;
      if (statusFilter === "overdue") {
        return !item.is_completed && info.kind === "overdue";
      }
      if (statusFilter === "due_today") {
        return !item.is_completed && info.kind === "due_today";
      }
      return true;
    });
  }, [enriched, statusFilter, courseFilter]);

  const toggleCompletion = async (item: AssignmentItem) => {
    if (togglingId) return;
    setTogglingId(item.id);
    try {
      const updated = await api.post<AssignmentItem>(
        `/api/assignments/${item.id}/completion`,
        { completed: !item.is_completed }
      );
      setAssignments((prev) =>
        prev.map((a) => (a.id === updated.id ? updated : a))
      );
      showToast(
        updated.is_completed
          ? t("assignmentsPage.markedComplete")
          : t("assignmentsPage.markedPending"),
        "success"
      );
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("assignmentsPage.toggleError"),
        "error"
      );
    } finally {
      setTogglingId(null);
    }
  };

  const renderBadge = (kind: DeadlineKind, calendarDays: number, hours: number, mins: number, overdueLabel: string) => {
    if (kind === "completed") {
      return <Badge tone="success">{t("assignmentsPage.statusCompleted")}</Badge>;
    }
    if (kind === "overdue") {
      return (
        <Badge tone="danger">
          {t("studentDash.overdueWithTime", { time: overdueLabel })}
        </Badge>
      );
    }
    if (kind === "due_today") {
      return (
        <Badge tone="amber">
          {hours > 0
            ? t("studentDash.dueTodayHours", { hours, mins })
            : t("studentDash.dueTodayMins", { mins })}
        </Badge>
      );
    }
    if (kind === "due_tomorrow") {
      return <Badge tone="amber">{t("studentDash.dueTomorrow")}</Badge>;
    }
    return (
      <Badge tone="navy">
        {t("studentDash.dueInDays", { days: calendarDays })}
      </Badge>
    );
  };

  return (
    <AppShell title={t("routes.assignments.title")}>
      <div className="space-y-5">
        <p className="text-sm text-(--ink-2)">
          {t("routes.assignments.subtitle")}
        </p>

        {/* Stats Strip */}
        {!loading && !error && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card className="p-4">
              <p className="text-xs font-semibold text-(--muted)">
                {t("assignmentsPage.statTotal")}
              </p>
              <p className="mt-1 text-2xl font-bold text-(--ink)">
                {stats.total}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-semibold text-(--muted)">
                {t("assignmentsPage.statPending")}
              </p>
              <p className="mt-1 text-2xl font-bold text-(--ink)">
                {stats.pending}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-semibold text-(--danger-text)">
                {t("assignmentsPage.statOverdue")}
              </p>
              <p className="mt-1 text-2xl font-bold text-(--danger-text)">
                {stats.overdue}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-semibold text-(--success-text)">
                {t("assignmentsPage.statCompleted")}
              </p>
              <p className="mt-1 text-2xl font-bold text-(--success-text)">
                {stats.completed}
              </p>
            </Card>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", "assignmentsPage.filterAll"],
                ["pending", "assignmentsPage.filterPending"],
                ["overdue", "assignmentsPage.filterOverdue"],
                ["due_today", "assignmentsPage.filterDueToday"],
                ["completed", "assignmentsPage.filterCompleted"],
              ] as const
            ).map(([key, labelKey]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                aria-pressed={statusFilter === key}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                  statusFilter === key
                    ? "border-(--line-strong) bg-(--solid) text-white"
                    : "border-(--line) bg-(--surface) text-(--ink) hover:bg-(--tint)"
                }`}
              >
                {t(labelKey)}
              </button>
            ))}
          </div>

          {courses.length > 0 && (
            <select
              aria-label={t("assignmentsPage.subjectFilter")}
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="w-full sm:w-56 rounded-xl border border-(--line) bg-(--surface) px-3 py-2 text-xs font-medium text-(--ink) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
            >
              <option value="__all__">{t("assignmentsPage.allSubjects")}</option>
              {courses.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </div>

        <p className="text-xs text-(--muted)">
          {t("assignmentsPage.trackingNote")}
        </p>

        {loading && (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <Card key={n} className="h-28 animate-pulse bg-(--tint)">
                <div className="h-full w-full" />
              </Card>
            ))}
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)]">
            <p className="text-sm font-medium text-(--danger-text)">{error}</p>
            <Button variant="ghost" onClick={() => void loadAssignments()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && filtered.length === 0 && (
          <EmptyState
            icon={<ClipboardList className="h-5 w-5" />}
            title={t("assignmentsPage.emptyTitle")}
            description={t("assignmentsPage.emptyDescription")}
          />
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className="space-y-3">
            {filtered.map(({ item, info }) => {
              const busy = togglingId === item.id;
              return (
                <Card
                  key={item.id}
                  className={`space-y-3 ${
                    item.is_completed
                      ? "border-[#22C55E]/40 bg-[color-mix(in_srgb,#16A34A_14%,transparent)]/60"
                      : info.kind === "overdue"
                        ? "border-[#EF4444]/50 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)]/60"
                        : info.kind === "due_today"
                          ? "border-(--line-strong) bg-(--accent-soft)"
                          : ""
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="navy">
                          {item.course_code} · {item.course_name}
                        </Badge>
                        {renderBadge(
                          info.kind,
                          info.calendarDays,
                          info.hoursRemaining,
                          info.minutesRemaining,
                          info.overdueLabel
                        )}
                      </div>
                      <h2 className="text-base font-semibold text-(--ink)">
                        {item.title}
                      </h2>
                    </div>

                    <Button
                      variant={item.is_completed ? "ghost" : "primary"}
                      disabled={busy}
                      className="min-h-9 shrink-0 px-3 py-1.5 text-xs"
                      onClick={() => void toggleCompletion(item)}
                    >
                      {busy ? (
                        <Spinner size="sm" />
                      ) : item.is_completed ? (
                        <CheckCircle2 className="h-4 w-4 text-(--success-text)" />
                      ) : (
                        <Circle className="h-4 w-4" />
                      )}
                      <span>
                        {item.is_completed
                          ? t("assignmentsPage.markPending")
                          : t("assignmentsPage.markComplete")}
                      </span>
                    </Button>
                  </div>

                  <p className="whitespace-pre-line text-sm text-(--ink-2)">
                    {item.description}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-(--line) pt-2.5 text-xs text-(--muted)">
                    <span className="inline-flex items-center gap-1.5">
                      <UserIcon className="h-3.5 w-3.5" />
                      <span>{item.faculty_name}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarClock className="h-3.5 w-3.5" />
                      <span>
                        {t("assignmentsPage.dueLabel")}:{" "}
                        <strong className="text-(--ink)">
                          {formatDateTime(item.deadline)}
                        </strong>
                      </span>
                    </span>
                    {item.is_completed && item.completed_at && (
                      <span className="inline-flex items-center gap-1.5 text-(--success-text)">
                        <Clock className="h-3.5 w-3.5" />
                        <span>
                          {t("assignmentsPage.completedOn", {
                            date: formatDateTime(item.completed_at),
                          })}
                        </span>
                      </span>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
