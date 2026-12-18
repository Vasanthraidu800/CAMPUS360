import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Bell,
  Bot,
  Calendar,
  CheckSquare,
  Clock,
  Compass,
  FileText,
  Megaphone,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { Badge, Button, Card, ListenButton } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../services/api";
import type {
  AssignmentItem,
  AttendanceMeResponse,
  NoticeItem,
  TimetableEntry,
} from "../types/academics";
import { getDeadlineDiffDays, getTodayShortDay } from "../utils/date";

export function StudentDashboardPage() {
  const { t } = useTranslation();
  const { user } = useAuth();

  const [attendance, setAttendance] = useState<AttendanceMeResponse | null>(
    null
  );
  const [timetable, setTimetable] = useState<TimetableEntry[]>([]);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [attRes, ttRes, noticeRes, assignRes, unreadRes] = await Promise.all([
        api.get<AttendanceMeResponse>("/api/attendance/me"),
        api.get<TimetableEntry[]>("/api/timetable/me"),
        api.get<NoticeItem[]>("/api/notices"),
        api.get<AssignmentItem[]>("/api/assignments"),
        api.get<{ unread_count: number }>("/api/notifications/unread-count"),
      ]);
      setAttendance(attRes);
      setTimetable(ttRes);
      setNotices(noticeRes);
      setAssignments(
        [...assignRes].sort(
          (a, b) =>
            new Date(a.deadline).getTime() - new Date(b.deadline).getTime()
        )
      );
      setUnreadCount(unreadRes.unread_count ?? 0);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : t("studentDash.loadError")
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const todayKey = getTodayShortDay();
  const todaysClasses = timetable.filter((e) => e.day_of_week === todayKey);
  const lowSubjects =
    attendance?.subjects.filter((s) => s.classes_needed_to_75 > 0) ?? [];
  const nextAssignment = assignments[0] ?? null;
  const recentNotices = notices.slice(0, 3);

  const renderDeadlineBadge = (deadlineIso: string) => {
    const diff = getDeadlineDiffDays(deadlineIso);
    if (diff < 0) {
      return <Badge tone="danger">{t("studentDash.overdue")}</Badge>;
    }
    if (diff === 0) {
      return <Badge tone="amber">{t("studentDash.dueToday")}</Badge>;
    }
    return (
      <Badge tone="navy">{t("studentDash.dueInDays", { days: diff })}</Badge>
    );
  };

  return (
    <AppShell title={t("routes.student.title")}>
      <div className="space-y-5">
        {/* Greeting + Profile Chips */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-[#0B1F3A]">
              {t("studentDash.greeting", { name: user?.name ?? "" })}
            </h2>
            <p className="text-sm text-[#334155]">
              {t("routes.student.subtitle")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {user?.department && (
              <Badge tone="navy">{user.department}</Badge>
            )}
            {user?.section && (
              <Badge tone="amber">
                {t("studentDash.sectionChip", { section: user.section })}
              </Badge>
            )}
          </div>
        </div>

        {/* Loading Skeleton */}
        {loading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <Card key={n} className="space-y-3">
                <div className="h-4 w-1/2 rounded-full bg-[#0B1F3A]/10 animate-pulse" />
                <div className="h-8 w-1/3 rounded-full bg-[#0B1F3A]/10 animate-pulse" />
              </Card>
            ))}
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
            <Button variant="ghost" onClick={() => void loadDashboard()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && (
          <>
            {/* Low-Attendance Banner */}
            {attendance?.low_attendance_alert && lowSubjects.length > 0 && (
              <Card className="border-[#F59E0B] bg-[#FFFBEB]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-[#78350F]">
                        {t("studentDash.lowAttendanceBanner")}
                      </p>
                      <ul className="space-y-0.5 text-xs text-[#78350F]">
                        {lowSubjects.map((s) => (
                          <li key={s.course_id}>
                            {s.course_code} ({s.percent}%) —{" "}
                            {t("attendance.needClasses", {
                              count: s.classes_needed_to_75,
                            })}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ListenButton
                      text={lowSubjects
                        .map(
                          (s) =>
                            `${s.course_code} ${s.percent} percent. ${t(
                              "attendance.needClasses",
                              { count: s.classes_needed_to_75 }
                            )}`
                        )
                        .join(". ")}
                    />
                    <Link
                      to="/student/attendance"
                      className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#132F56]"
                    >
                      {t("nav.attendance")}
                    </Link>
                  </div>
                </div>
              </Card>
            )}

            {/* Stat Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Link to="/student/attendance" className="block">
                <Card className="h-full transition-colors hover:border-[#F59E0B]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#475569]">
                      {t("studentDash.overallAttendance")}
                    </span>
                    <CheckSquare className="h-4 w-4 text-[#0B1F3A]" />
                  </div>
                  <p className="mt-2 text-2xl font-bold text-[#0B1F3A]">
                    {attendance?.overall_percent ?? 0}%
                  </p>
                </Card>
              </Link>

              <Link to="/student/timetable" className="block">
                <Card className="h-full transition-colors hover:border-[#F59E0B]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#475569]">
                      {t("studentDash.todaysClasses")} ({todayKey})
                    </span>
                    <Calendar className="h-4 w-4 text-[#0B1F3A]" />
                  </div>
                  <p className="mt-2 text-2xl font-bold text-[#0B1F3A]">
                    {todaysClasses.length}
                  </p>
                </Card>
              </Link>

              <Link to="/student/notices" className="block">
                <Card className="h-full transition-colors hover:border-[#F59E0B]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#475569]">
                      {t("studentDash.unreadNotifs")}
                    </span>
                    <Bell className="h-4 w-4 text-[#F59E0B]" />
                  </div>
                  <p className="mt-2 text-2xl font-bold text-[#0B1F3A]">
                    {unreadCount}
                  </p>
                </Card>
              </Link>

              <Card className="h-full">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#475569]">
                    {t("studentDash.nextAssignment")}
                  </span>
                  <Clock className="h-4 w-4 text-[#0B1F3A]" />
                </div>
                {nextAssignment ? (
                  <div className="mt-2 space-y-1">
                    <p className="truncate text-sm font-semibold text-[#0B1F3A]">
                      {nextAssignment.title}
                    </p>
                    {renderDeadlineBadge(nextAssignment.deadline)}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-[#475569]">
                    {t("studentDash.noUpcomingAssignments")}
                  </p>
                )}
              </Card>
            </div>

            {/* Quick Actions */}
            <Card className="space-y-3">
              <h3 className="text-sm font-semibold text-[#0B1F3A]">
                {t("studentDash.quickActions")}
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <Link
                  to="/assistant"
                  className="flex items-center gap-2.5 rounded-xl border border-[#0B1F3A]/15 bg-[#F8F7F4] px-4 py-3 text-sm font-semibold text-[#0B1F3A] hover:border-[#F59E0B]"
                >
                  <Bot className="h-4 w-4 text-[#F59E0B]" />
                  <span>{t("studentDash.askAi")}</span>
                </Link>
                <Link
                  to="/services"
                  className="flex items-center gap-2.5 rounded-xl border border-[#0B1F3A]/15 bg-[#F8F7F4] px-4 py-3 text-sm font-semibold text-[#0B1F3A] hover:border-[#F59E0B]"
                >
                  <FileText className="h-4 w-4 text-[#F59E0B]" />
                  <span>{t("studentDash.findService")}</span>
                </Link>
                <Link
                  to="/navigation"
                  className="flex items-center gap-2.5 rounded-xl border border-[#0B1F3A]/15 bg-[#F8F7F4] px-4 py-3 text-sm font-semibold text-[#0B1F3A] hover:border-[#F59E0B]"
                >
                  <Compass className="h-4 w-4 text-[#F59E0B]" />
                  <span>{t("studentDash.navigateCampus")}</span>
                </Link>
              </div>
            </Card>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Today's Classes Preview */}
              <Card className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#0B1F3A]">
                    {t("studentDash.todaysClasses")}
                  </h3>
                  <Link
                    to="/student/timetable"
                    className="text-xs font-semibold text-[#0B1F3A] underline"
                  >
                    {t("studentDash.viewAll")}
                  </Link>
                </div>
                {todaysClasses.length === 0 ? (
                  <p className="text-xs text-[#475569]">
                    {t("studentDash.noClassesToday")}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {todaysClasses.map((cls) => (
                      <li
                        key={cls.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#0B1F3A]/10 bg-[#F8F7F4] px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#0B1F3A]">
                            {cls.course_code} · {cls.course_name}
                          </p>
                          <p className="text-xs text-[#334155]">
                            {cls.start_time}–{cls.end_time} · {cls.faculty_name}
                          </p>
                        </div>
                        <Link
                          to={`/navigation?destination=${encodeURIComponent(
                            cls.room_node_id
                          )}`}
                          className="shrink-0 rounded-lg border border-[#0B1F3A]/15 bg-white px-2.5 py-1 text-xs font-semibold text-[#0B1F3A] hover:border-[#F59E0B]"
                        >
                          {t("timetable.navigateRoom")}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              {/* Recent Notices */}
              <Card className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#0B1F3A]">
                    <Megaphone className="h-4 w-4 text-[#F59E0B]" />
                    <span>{t("studentDash.recentNotices")}</span>
                  </h3>
                  <Link
                    to="/student/notices"
                    className="text-xs font-semibold text-[#0B1F3A] underline"
                  >
                    {t("studentDash.viewAll")}
                  </Link>
                </div>
                <ul className="space-y-2">
                  {recentNotices.map((n) => (
                    <li
                      key={n.id}
                      className={`rounded-xl border p-3 ${
                        n.priority === "emergency"
                          ? "border-[#EF4444]/50 bg-[#FEF2F2]"
                          : "border-[#0B1F3A]/10 bg-[#F8F7F4]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-[#0B1F3A]">
                          {n.title}
                        </p>
                        {n.priority === "emergency" && (
                          <div className="flex items-center gap-1.5">
                            <ListenButton text={`${n.title}. ${n.body}`} />
                            <Badge tone="danger">
                              {t("notices.emergencyBadge")}
                            </Badge>
                          </div>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-[#334155]">
                        {n.body}
                      </p>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>

            {/* Assignments Strip */}
            <Card className="space-y-3">
              <h3 className="text-sm font-semibold text-[#0B1F3A]">
                {t("studentDash.assignmentsHeading")}
              </h3>
              {assignments.length === 0 ? (
                <p className="text-xs text-[#475569]">
                  {t("studentDash.noUpcomingAssignments")}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {assignments.map((a) => (
                    <div
                      key={a.id}
                      className="rounded-xl border border-[#0B1F3A]/10 bg-[#F8F7F4] p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Badge tone="amber">{a.course_code}</Badge>
                        {renderDeadlineBadge(a.deadline)}
                      </div>
                      <p className="text-sm font-semibold text-[#0B1F3A]">
                        {a.title}
                      </p>
                      <p className="line-clamp-2 text-xs text-[#334155]">
                        {a.description}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </AppShell>
  );
}
