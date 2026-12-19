import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Bell,
  BookOpen,
  Bot,
  Calendar,
  CheckSquare,
  Clock,
  Compass,
  FileText,
  Megaphone,
  NotebookPen,
  Search,
  X,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { Badge, Button, Card, ListenButton } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { useNotifications } from "../context/NotificationContext";
import { api, ApiError } from "../services/api";
import type {
  AssignmentItem,
  AttendanceMeResponse,
  NoticeItem,
  TimetableEntry,
} from "../types/academics";
import {
  formatDateTime,
  getDeadlineInfo,
  getTodayDay,
  getTodayShortDay,
  isSameLocalDay,
} from "../utils/date";

export function StudentDashboardPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { unreadCount } = useNotifications();
  const navigate = useNavigate();

  const [attendance, setAttendance] = useState<AttendanceMeResponse | null>(
    null
  );
  const [timetable, setTimetable] = useState<TimetableEntry[]>([]);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [noticeScope, setNoticeScope] = useState<"today" | "all">("today");
  const [selectedNotice, setSelectedNotice] = useState<NoticeItem | null>(null);
  const [serviceQuery, setServiceQuery] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [attRes, ttRes, noticeRes, assignRes] = await Promise.all([
        api.get<AttendanceMeResponse>("/api/attendance/me"),
        api.get<TimetableEntry[]>("/api/timetable/me"),
        api.get<NoticeItem[]>("/api/notices"),
        api.get<AssignmentItem[]>("/api/assignments"),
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

  const todayFull = getTodayDay();
  const todayKey = getTodayShortDay();
  const todaysClasses = todayKey
    ? timetable
        .filter((e) => e.day_of_week === todayKey)
        .sort((a, b) => a.start_time.localeCompare(b.start_time))
    : [];

  const lowSubjects =
    attendance?.subjects.filter((s) => s.total > 0 && s.classes_needed_to_75 > 0) ??
    [];

  // Pick earliest incomplete upcoming assignment; fallback to earliest incomplete overdue
  const nextAssignment = useMemo(() => {
    const incomplete = assignments.filter((a) => !a.is_completed);
    const upcoming = incomplete.filter(
      (a) => getDeadlineInfo(a.deadline, false).kind !== "overdue"
    );
    return upcoming[0] ?? incomplete[0] ?? null;
  }, [assignments]);

  const sortedNotices = useMemo(() => {
    return [...notices].sort((a, b) => {
      if (a.priority !== b.priority) {
        return a.priority === "emergency" ? -1 : 1;
      }
      return (
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    });
  }, [notices]);

  const todayNotices = useMemo(
    () => sortedNotices.filter((n) => isSameLocalDay(n.created_at)),
    [sortedNotices]
  );

  const visibleNotices = (noticeScope === "today" ? todayNotices : sortedNotices).slice(
    0,
    4
  );

  const openNotice = async (notice: NoticeItem) => {
    setSelectedNotice(notice);
    if (!notice.is_read) {
      try {
        await api.post(`/api/notices/${notice.id}/read`);
        setNotices((prev) =>
          prev.map((n) => (n.id === notice.id ? { ...n, is_read: true } : n))
        );
        setSelectedNotice({ ...notice, is_read: true });
      } catch {
        // Keep modal open with current state
      }
    }
  };

  const handleQuickServiceSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = serviceQuery.trim();
    navigate(q ? `/services?q=${encodeURIComponent(q)}` : "/services");
  };

  const renderDeadlineBadge = (a: AssignmentItem) => {
    const info = getDeadlineInfo(a.deadline, a.is_completed);
    if (info.kind === "completed") {
      return <Badge tone="success">{t("assignmentsPage.statusCompleted")}</Badge>;
    }
    if (info.kind === "overdue") {
      return (
        <Badge tone="danger">
          {t("studentDash.overdueWithTime", { time: info.overdueLabel })}
        </Badge>
      );
    }
    if (info.kind === "due_today") {
      return (
        <Badge tone="amber">
          {info.hoursRemaining > 0
            ? t("studentDash.dueTodayHours", {
                hours: info.hoursRemaining,
                mins: info.minutesRemaining,
              })
            : t("studentDash.dueTodayMins", { mins: info.minutesRemaining })}
        </Badge>
      );
    }
    if (info.kind === "due_tomorrow") {
      return <Badge tone="amber">{t("studentDash.dueTomorrow")}</Badge>;
    }
    return (
      <Badge tone="navy">
        {t("studentDash.dueInDays", { days: info.calendarDays })}
      </Badge>
    );
  };

  const displaySection = user?.full_section || user?.section;

  return (
    <AppShell title={t("routes.student.title")}>
      <div className="space-y-5">
        {/* Greeting + Personalized Profile Chips */}
        <div className="hero-student flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#E4E2F5] p-5 sm:p-6">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#202344]">
              {t("studentDash.greeting", { name: user?.name ?? "" })}
            </h2>
            <p className="text-sm text-[#5B5E7A]">
              {t("routes.student.subtitle")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {user?.roll_number && (
              <Badge tone="neutral">
                {t("studentDash.rollChip", { roll: user.roll_number })}
              </Badge>
            )}
            {user?.department && <Badge tone="navy">{user.department}</Badge>}
            {user?.year && (
              <Badge tone="navy">
                {t("studentDash.yearChip", { year: user.year })}
              </Badge>
            )}
            {displaySection && (
              <Badge tone="amber">
                {t("studentDash.sectionChip", { section: displaySection })}
              </Badge>
            )}
          </div>
        </div>

        {/* Quick Search for Campus Services */}
        <form
          onSubmit={handleQuickServiceSearch}
          className="flex flex-col gap-2 rounded-[18px] border border-[#E4E2F5] bg-white p-2.5 shadow-[0_1px_3px_rgba(32,35,68,0.05)] sm:flex-row sm:items-center"
        >
          <div className="relative flex-1">
            <label htmlFor="dash-service-search" className="sr-only">
              {t("services.searchLabel")}
            </label>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6E8A]" />
            <input
              id="dash-service-search"
              type="search"
              value={serviceQuery}
              onChange={(e) => setServiceQuery(e.target.value)}
              placeholder={t("studentDash.quickServicePlaceholder")}
              className="w-full rounded-xl bg-[#F7F7FC] py-2 pl-9 pr-3 text-sm text-[#202344] placeholder:text-[#6B6E8A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5146E5]"
            />
          </div>
          <Button type="submit" className="min-h-10 shrink-0 px-4 text-xs">
            {t("studentDash.searchServicesBtn")}
          </Button>
        </form>

        {/* Loading Skeleton */}
        {loading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <Card key={n} className="space-y-3">
                <div className="h-4 w-1/2 rounded-full bg-[#ECE9FF] animate-pulse" />
                <div className="h-8 w-1/3 rounded-full bg-[#ECE9FF] animate-pulse" />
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
            {attendance?.low_attendance_alert &&
              (lowSubjects.length > 0 || attendance.overall_low_attendance) && (
                <Card className="border-[#F5D98B] bg-[#FFFBEB]">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-[#78350F]">
                          {t("studentDash.lowAttendanceBanner")}
                        </p>
                        <ul className="space-y-0.5 text-xs text-[#78350F]">
                          {attendance.overall_low_attendance &&
                            lowSubjects.length === 0 && (
                              <li>
                                {t("attendance.overallTitle")} (
                                {attendance.overall_percent}%) —{" "}
                                {t("attendance.needClasses", {
                                  count: attendance.overall_classes_needed_to_75,
                                })}
                              </li>
                            )}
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
                        text={attendance.alerts.join(". ")}
                      />
                      <Link
                        to="/student/attendance"
                        className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl bg-[#5146E5] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#4338CA]"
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
                <Card className="h-full transition-colors hover:border-[#C9C3FF]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#6B6E8A]">
                      {t("studentDash.overallAttendance")}
                    </span>
                    <span className="icon-tile icon-tile-lavender"><CheckSquare className="h-5 w-5" /></span>
                  </div>
                  <p className="mt-2 text-2xl font-bold text-[#202344]">
                    {attendance && attendance.total_classes > 0
                      ? `${attendance.overall_percent}%`
                      : "—"}
                  </p>
                  <p className="mt-1 text-xs text-[#8A8DA8]">
                    {attendance && attendance.total_classes > 0
                      ? t("attendance.attendedOf", {
                          attended: attendance.total_attended,
                          total: attendance.total_classes,
                        })
                      : t("attendance.noRecordsYet")}
                  </p>
                </Card>
              </Link>

              <Link to="/student/timetable" className="block">
                <Card className="h-full transition-colors hover:border-[#C9C3FF]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#6B6E8A]">
                      {t("studentDash.todaysClasses")} ({todayFull})
                    </span>
                    <span className="icon-tile icon-tile-blue"><Calendar className="h-5 w-5" /></span>
                  </div>
                  <p className="mt-2 text-2xl font-bold text-[#202344]">
                    {todaysClasses.length}
                  </p>
                </Card>
              </Link>

              <Link to="/student/notifications" className="block">
                <Card className="h-full transition-colors hover:border-[#C9C3FF]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#6B6E8A]">
                      {t("studentDash.unreadNotifs")}
                    </span>
                    <span className="icon-tile icon-tile-amber"><Bell className="h-5 w-5" /></span>
                  </div>
                  <p className="mt-2 text-2xl font-bold text-[#202344]">
                    {unreadCount}
                  </p>
                </Card>
              </Link>

              <Link to="/student/assignments" className="block">
                <Card className="h-full transition-colors hover:border-[#C9C3FF]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#6B6E8A]">
                      {t("studentDash.nextAssignment")}
                    </span>
                    <span className="icon-tile icon-tile-pink"><Clock className="h-5 w-5" /></span>
                  </div>
                  {nextAssignment ? (
                    <div className="mt-2 space-y-1">
                      <p className="truncate text-sm font-semibold text-[#202344]">
                        {nextAssignment.title}
                      </p>
                      {renderDeadlineBadge(nextAssignment)}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-[#6B6E8A]">
                      {t("studentDash.noUpcomingAssignments")}
                    </p>
                  )}
                </Card>
              </Link>
            </div>

            {/* Quick Actions */}
            <Card className="space-y-3">
              <h3 className="text-sm font-semibold text-[#202344]">
                {t("studentDash.quickActions")}
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                <Link
                  to="/assistant"
                  className="flex items-center gap-2.5 rounded-xl border border-[#E4E2F5] bg-[#F7F7FC] px-3.5 py-2.5 text-sm font-semibold text-[#202344] hover:border-[#C9C3FF]"
                >
                  <Bot className="h-4 w-4 shrink-0 text-[#5146E5]" />
                  <span className="truncate">{t("studentDash.askAi")}</span>
                </Link>
                <Link
                  to="/services"
                  className="flex items-center gap-2.5 rounded-xl border border-[#E4E2F5] bg-[#F7F7FC] px-3.5 py-2.5 text-sm font-semibold text-[#202344] hover:border-[#C9C3FF]"
                >
                  <FileText className="h-4 w-4 shrink-0 text-[#5146E5]" />
                  <span className="truncate">{t("studentDash.findService")}</span>
                </Link>
                <Link
                  to="/navigation"
                  className="flex items-center gap-2.5 rounded-xl border border-[#E4E2F5] bg-[#F7F7FC] px-3.5 py-2.5 text-sm font-semibold text-[#202344] hover:border-[#C9C3FF]"
                >
                  <Compass className="h-4 w-4 shrink-0 text-[#5146E5]" />
                  <span className="truncate">
                    {t("studentDash.navigateCampus")}
                  </span>
                </Link>
                <Link
                  to="/student/materials"
                  className="flex items-center gap-2.5 rounded-xl border border-[#E4E2F5] bg-[#F7F7FC] px-3.5 py-2.5 text-sm font-semibold text-[#202344] hover:border-[#C9C3FF]"
                >
                  <BookOpen className="h-4 w-4 shrink-0 text-[#5146E5]" />
                  <span className="truncate">{t("nav.materials")}</span>
                </Link>
                <Link
                  to="/student/notes"
                  className="flex items-center gap-2.5 rounded-xl border border-[#E4E2F5] bg-[#F7F7FC] px-3.5 py-2.5 text-sm font-semibold text-[#202344] hover:border-[#C9C3FF]"
                >
                  <NotebookPen className="h-4 w-4 shrink-0 text-[#5146E5]" />
                  <span className="truncate">{t("nav.notes")}</span>
                </Link>
              </div>
            </Card>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 [&>*:first-child]:lg:col-span-2">
              {/* Today's Classes Preview */}
              <Card className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#202344]">
                    {t("studentDash.todaysClasses")}
                  </h3>
                  <Link
                    to="/student/timetable"
                    className="text-xs font-semibold text-[#202344] underline"
                  >
                    {t("studentDash.viewAll")}
                  </Link>
                </div>
                {todaysClasses.length === 0 ? (
                  <p className="text-xs text-[#6B6E8A]">
                    {todayFull === "Sun"
                      ? t("studentDash.sundayNoClasses")
                      : t("studentDash.noClassesToday")}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {todaysClasses.map((cls) => (
                      <li
                        key={cls.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#E4E2F5] bg-[#F7F7FC] px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#202344]">
                            {cls.course_code} · {cls.course_name}
                          </p>
                          <p className="text-xs text-[#5B5E7A]">
                            {cls.start_time}–{cls.end_time} · {cls.faculty_name}
                          </p>
                          <p className="text-[11px] text-[#8A8DA8]">
                            {cls.room_name || cls.room_node_id}
                          </p>
                        </div>
                        <Link
                          to={`/navigation?destination=${encodeURIComponent(
                            cls.room_node_id
                          )}`}
                          className="shrink-0 rounded-lg border border-[#E4E2F5] bg-white px-2.5 py-1 text-xs font-semibold text-[#202344] hover:border-[#C9C3FF]"
                        >
                          {t("timetable.navigateRoom")}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              {/* Today's Alerts & Recent Notices (Clickable) */}
              <Card className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#202344]">
                    <Megaphone className="h-4 w-4 text-[#5146E5]" />
                    <span>{t("studentDash.recentNotices")}</span>
                  </h3>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-lg border border-[#E4E2F5] p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setNoticeScope("today")}
                        className={`rounded-md px-2 py-0.5 font-semibold cursor-pointer ${
                          noticeScope === "today"
                            ? "bg-[#5146E5] text-white"
                            : "text-[#202344]"
                        }`}
                      >
                        {t("notices.todayOnly")} ({todayNotices.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setNoticeScope("all")}
                        className={`rounded-md px-2 py-0.5 font-semibold cursor-pointer ${
                          noticeScope === "all"
                            ? "bg-[#5146E5] text-white"
                            : "text-[#202344]"
                        }`}
                      >
                        {t("notices.allCategories")}
                      </button>
                    </div>
                    <Link
                      to="/student/notices"
                      className="text-xs font-semibold text-[#202344] underline"
                    >
                      {t("studentDash.viewAll")}
                    </Link>
                  </div>
                </div>

                {visibleNotices.length === 0 ? (
                  <p className="text-xs text-[#6B6E8A]">
                    {noticeScope === "today"
                      ? t("studentDash.noTodayNotices")
                      : t("notices.emptyTitle")}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {visibleNotices.map((n) => (
                      <li key={n.id}>
                        <button
                          type="button"
                          onClick={() => void openNotice(n)}
                          className={`w-full text-left rounded-xl border p-3 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5146E5] ${
                            n.priority === "emergency"
                              ? "border-[#EF4444]/60 bg-[#FEF2F2] hover:border-[#DC2626]"
                              : "border-[#E4E2F5] bg-[#F7F7FC] hover:border-[#C9C3FF]"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {!n.is_read && (
                                <span
                                  aria-label={t("notices.unreadBadge")}
                                  className="h-2 w-2 shrink-0 rounded-full bg-[#5146E5]"
                                />
                              )}
                              <p className="truncate text-sm font-semibold text-[#202344]">
                                {n.title}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {n.priority === "emergency" && (
                                <Badge tone="danger">
                                  {t("notices.emergencyBadge")}
                                </Badge>
                              )}
                              <span className="text-[11px] text-[#8A8DA8]">
                                {formatDateTime(n.created_at)}
                              </span>
                            </div>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs text-[#5B5E7A]">
                            {n.body}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            {/* Assignments Strip */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#202344]">
                  {t("studentDash.assignmentsHeading")}
                </h3>
                <Link
                  to="/student/assignments"
                  className="text-xs font-semibold text-[#202344] underline"
                >
                  {t("studentDash.viewAll")}
                </Link>
              </div>
              {assignments.length === 0 ? (
                <p className="text-xs text-[#6B6E8A]">
                  {t("studentDash.noUpcomingAssignments")}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {assignments.slice(0, 6).map((a) => (
                    <Link
                      key={a.id}
                      to="/student/assignments"
                      className="block rounded-xl border border-[#E4E2F5] bg-[#F7F7FC] p-3.5 space-y-2 transition-colors hover:border-[#C9C3FF]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Badge tone="amber">{a.course_code}</Badge>
                        {renderDeadlineBadge(a)}
                      </div>
                      <p className="text-sm font-semibold text-[#202344]">
                        {a.title}
                      </p>
                      <p className="line-clamp-2 text-xs text-[#5B5E7A]">
                        {a.description}
                      </p>
                      <p className="text-[11px] text-[#8A8DA8]">
                        {t("assignmentsPage.dueLabel")}:{" "}
                        {formatDateTime(a.deadline)}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}
      </div>

      {/* Notice Detail Modal */}
      {selectedNotice && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dash-notice-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#F1F0FA]0 p-4"
        >
          <Card className="max-h-[85vh] w-full max-w-lg overflow-y-auto p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#E4E2F5] pb-3">
              <div className="space-y-1">
                <div className="flex flex-wrap gap-1.5">
                  {selectedNotice.priority === "emergency" && (
                    <Badge tone="danger">{t("notices.emergencyBadge")}</Badge>
                  )}
                  <Badge tone="amber">{selectedNotice.category}</Badge>
                </div>
                <h2
                  id="dash-notice-modal-title"
                  className="text-lg font-semibold text-[#202344]"
                >
                  {selectedNotice.title}
                </h2>
              </div>
              <button
                type="button"
                aria-label={t("common.close")}
                onClick={() => setSelectedNotice(null)}
                className="rounded-lg p-1 text-[#202344] hover:bg-[#F4F2FF] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="whitespace-pre-line text-sm leading-relaxed text-[#202344]">
              {selectedNotice.body}
            </p>

            {selectedNotice.priority === "emergency" && (
              <ListenButton
                text={`${selectedNotice.title}. ${selectedNotice.body}`}
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E2F5] pt-3 text-xs text-[#6B6E8A]">
              <span>
                {t("notices.postedBy", { role: selectedNotice.author_role })}
              </span>
              <span>{formatDateTime(selectedNotice.created_at)}</span>
            </div>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
