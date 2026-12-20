import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  BookOpen,
  Bot,
  Calendar,
  CheckSquare,
  ClipboardList,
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
  const [noticeScope, setNoticeScope] = useState<"today" | "all">("all");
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
  const formattedToday = useMemo(
    () =>
      new Intl.DateTimeFormat(undefined, {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(new Date()),
    []
  );

  const todaysClasses = todayKey
    ? timetable
        .filter((e) => e.day_of_week === todayKey)
        .sort((a, b) => a.start_time.localeCompare(b.start_time))
    : [];

  const pendingAssignments = useMemo(
    () => assignments.filter((a) => !a.is_completed),
    [assignments]
  );

  const lowSubjects =
    attendance?.subjects.filter(
      (s) => s.total > 0 && s.classes_needed_to_75 > 0
    ) ?? [];

  const nextAssignment = useMemo(() => {
    const upcoming = pendingAssignments.filter(
      (a) => getDeadlineInfo(a.deadline, false).kind !== "overdue"
    );
    return upcoming[0] ?? pendingAssignments[0] ?? null;
  }, [pendingAssignments]);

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

  const visibleNotices = (
    noticeScope === "today" ? todayNotices : sortedNotices
  ).slice(0, 4);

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
        <Badge tone="orange">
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

  const quickShortcuts = [
    { to: "/assistant", label: t("studentDash.askAi"), icon: Bot, tile: "icon-tile-royal" },
    { to: "/student/attendance", label: t("nav.attendance"), icon: CheckSquare, tile: "icon-tile-emerald" },
    { to: "/student/timetable", label: t("nav.timetable"), icon: Calendar, tile: "icon-tile-navy" },
    { to: "/student/assignments", label: t("nav.assignments"), icon: ClipboardList, tile: "icon-tile-orange" },
    { to: "/student/materials", label: t("nav.materials"), icon: BookOpen, tile: "icon-tile-royal" },
    { to: "/navigation", label: t("nav.navigation"), icon: Compass, tile: "icon-tile-emerald" },
    { to: "/student/notes", label: t("nav.notes"), icon: NotebookPen, tile: "icon-tile-gold" },
    { to: "/services", label: t("nav.services"), icon: FileText, tile: "icon-tile-navy" },
  ];

  return (
    <AppShell title={t("routes.student.title")}>
      <div className="space-y-6">
        {/* Deep Navy Welcome Hero Banner */}
        <div className="hero-navy relative overflow-hidden rounded-2xl p-6 shadow-[0_12px_32px_rgba(11,31,58,0.16)] sm:p-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-12 h-48 w-48 rounded-full bg-[#F5B700]/15 blur-2xl"
          />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#F5B700]">
                {formattedToday}
              </p>
              <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                {t("studentDash.greeting", { name: user?.name ?? "" })}
              </h2>
              <p className="text-sm text-[#CBD5E1]">
                {t("routes.student.subtitle")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {user?.roll_number && (
                <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
                  {t("studentDash.rollChip", { roll: user.roll_number })}
                </span>
              )}
              {user?.department && (
                <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
                  {user.department}
                </span>
              )}
              {user?.year && (
                <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
                  {t("studentDash.yearChip", { year: user.year })}
                </span>
              )}
              {displaySection && (
                <span className="rounded-full border border-[#F5B700]/40 bg-[#F5B700]/20 px-3 py-1 text-xs font-semibold text-[#FDE68A]">
                  {t("studentDash.sectionChip", { section: displaySection })}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Quick Search Bar */}
        <form
          onSubmit={handleQuickServiceSearch}
          className="flex flex-col gap-2 rounded-2xl border border-[#E2E8F0] bg-white p-2.5 shadow-[0_2px_10px_rgba(11,31,58,0.04)] sm:flex-row sm:items-center"
        >
          <div className="relative flex-1">
            <label htmlFor="dash-service-search" className="sr-only">
              {t("services.searchLabel")}
            </label>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              id="dash-service-search"
              type="search"
              value={serviceQuery}
              onChange={(e) => setServiceQuery(e.target.value)}
              placeholder={t("studentDash.quickServicePlaceholder")}
              className="w-full rounded-xl bg-[#F8FAFC] py-2.5 pl-10 pr-3 text-sm text-[#0B1F3A] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/25"
            />
          </div>
          <Button type="submit" className="min-h-10 shrink-0 px-5 text-xs">
            {t("studentDash.searchServicesBtn")}
          </Button>
        </form>

        {/* Loading Skeletons */}
        {loading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="skeleton h-32 rounded-2xl" />
            ))}
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#FECACA] bg-[#FEF2F2]">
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
                <Card className="border-[#FED7AA] bg-[#FFF7ED]">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3">
                      <span className="icon-tile icon-tile-orange !h-9 !w-9">
                        <AlertTriangle className="h-4 w-4" />
                      </span>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-[#9A3412]">
                          {t("studentDash.lowAttendanceBanner")}
                        </p>
                        <ul className="space-y-0.5 text-xs text-[#9A3412]">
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
                      <ListenButton text={attendance.alerts.join(". ")} />
                      <Link
                        to="/student/attendance"
                        className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#102A52]"
                      >
                        {t("nav.attendance")}
                      </Link>
                    </div>
                  </div>
                </Card>
              )}

            {/* 4 Premium KPI Stat Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Link to="/student/attendance" className="block">
                <Card className="card-hover h-full">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                      {t("studentDash.overallAttendance")}
                    </span>
                    <span className="icon-tile icon-tile-emerald">
                      <CheckSquare className="h-5 w-5" />
                    </span>
                  </div>
                  <p className="mt-3 text-3xl font-bold tracking-tight text-[#0B1F3A]">
                    {attendance && attendance.total_classes > 0
                      ? `${attendance.overall_percent}%`
                      : "—"}
                  </p>
                  <p className="mt-1.5 text-xs text-[#64748B]">
                    {attendance && attendance.total_classes > 0
                      ? t("attendance.attendedOf", {
                          attended: attendance.total_attended,
                          total: attendance.total_classes,
                        })
                      : t("attendance.noRecordsYet")}
                  </p>
                </Card>
              </Link>

              <Link to="/student/assignments" className="block">
                <Card className="card-hover h-full">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                      Pending Assignments
                    </span>
                    <span className="icon-tile icon-tile-orange">
                      <Clock className="h-5 w-5" />
                    </span>
                  </div>
                  <p className="mt-3 text-3xl font-bold tracking-tight text-[#0B1F3A]">
                    {pendingAssignments.length}
                  </p>
                  {nextAssignment ? (
                    <div className="mt-1.5 flex items-center gap-2">
                      {renderDeadlineBadge(nextAssignment)}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-xs text-[#64748B]">
                      {t("studentDash.noUpcomingAssignments")}
                    </p>
                  )}
                </Card>
              </Link>

              <Link to="/student/timetable" className="block">
                <Card className="card-hover h-full">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                      {t("studentDash.todaysClasses")}
                    </span>
                    <span className="icon-tile icon-tile-royal">
                      <Calendar className="h-5 w-5" />
                    </span>
                  </div>
                  <p className="mt-3 text-3xl font-bold tracking-tight text-[#0B1F3A]">
                    {todaysClasses.length}
                  </p>
                  <p className="mt-1.5 text-xs text-[#64748B]">
                    Scheduled for {todayFull}
                  </p>
                </Card>
              </Link>

              <Link to="/student/notifications" className="block">
                <Card className="card-hover h-full">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                      {t("studentDash.unreadNotifs")}
                    </span>
                    <span className="icon-tile icon-tile-gold">
                      <Bell className="h-5 w-5" />
                    </span>
                  </div>
                  <p className="mt-3 text-3xl font-bold tracking-tight text-[#0B1F3A]">
                    {unreadCount}
                  </p>
                  <p className="mt-1.5 text-xs text-[#64748B]">
                    Unread campus alerts
                  </p>
                </Card>
              </Link>
            </div>

            {/* Quick Access — All 8 Shortcuts */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold uppercase tracking-[0.04em] text-[#0B1F3A]">
                  {t("studentDash.quickActions")}
                </h3>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
                {quickShortcuts.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      className="group flex flex-col items-center gap-2.5 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-4 text-center transition-all hover:-translate-y-0.5 hover:border-[#1D4ED8]/40 hover:bg-white hover:shadow-[0_8px_20px_rgba(11,31,58,0.06)]"
                    >
                      <span className={`icon-tile ${item.tile}`}>
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="text-xs font-semibold text-[#0B1F3A] group-hover:text-[#1D4ED8]">
                        {item.label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </Card>

            {/* Schedule & Recent Notices Timeline */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <Card className="space-y-4 lg:col-span-7">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-base font-bold text-[#0B1F3A]">
                    <Calendar className="h-4 w-4 text-[#1D4ED8]" />
                    <span>{t("studentDash.todaysClasses")}</span>
                  </h3>
                  <Link
                    to="/student/timetable"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
                  >
                    <span>{t("studentDash.viewAll")}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {todaysClasses.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-[#64748B]">
                    {todayFull === "Sun"
                      ? t("studentDash.sundayNoClasses")
                      : t("studentDash.noClassesToday")}
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {todaysClasses.map((cls) => (
                      <li
                        key={cls.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 transition-colors hover:border-[#CBD5E1] hover:bg-white"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="rounded-lg bg-[#0B1F3A] px-2.5 py-1.5 text-center text-[11px] font-bold text-white shrink-0">
                            <div>{cls.start_time}</div>
                            <div className="text-[10px] font-medium text-[#93A8C7]">
                              {cls.end_time}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-bold text-[#0B1F3A]">
                                {cls.course_code} · {cls.course_name}
                              </p>
                              {cls.status !== "scheduled" && (
                                <Badge
                                  tone={
                                    cls.status === "cancelled"
                                      ? "danger"
                                      : "orange"
                                  }
                                >
                                  {t(`timetable.status.${cls.status}`)}
                                </Badge>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-[#475569]">
                              {cls.faculty_name}
                            </p>
                            <p className="text-[11px] text-[#64748B]">
                              {cls.room_name || cls.room_node_id}
                            </p>
                          </div>
                        </div>
                        <Link
                          to={`/navigation?destination=${encodeURIComponent(
                            cls.room_node_id
                          )}`}
                          className="shrink-0 rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] hover:border-[#1D4ED8] hover:text-[#1D4ED8] transition-colors"
                        >
                          {t("timetable.navigateRoom")}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card className="space-y-4 lg:col-span-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-base font-bold text-[#0B1F3A]">
                    <Megaphone className="h-4 w-4 text-[#1D4ED8]" />
                    <span>{t("studentDash.recentNotices")}</span>
                  </h3>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setNoticeScope("today")}
                        className={`rounded-lg px-2.5 py-1 font-semibold cursor-pointer ${
                          noticeScope === "today"
                            ? "bg-[#0B1F3A] text-white"
                            : "text-[#475569]"
                        }`}
                      >
                        {t("notices.todayOnly")} ({todayNotices.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setNoticeScope("all")}
                        className={`rounded-lg px-2.5 py-1 font-semibold cursor-pointer ${
                          noticeScope === "all"
                            ? "bg-[#0B1F3A] text-white"
                            : "text-[#475569]"
                        }`}
                      >
                        {t("notices.allCategories")}
                      </button>
                    </div>
                  </div>
                </div>

                {visibleNotices.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-[#64748B]">
                    {noticeScope === "today"
                      ? t("studentDash.noTodayNotices")
                      : t("notices.emptyTitle")}
                  </p>
                ) : (
                  <ul className="relative space-y-2.5 border-l-2 border-[#E2E8F0] pl-4">
                    {visibleNotices.map((n) => (
                      <li key={n.id} className="relative">
                        <span
                          aria-hidden="true"
                          className={`absolute -left-[21px] top-3.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${
                            n.priority === "emergency"
                              ? "bg-[#DC2626]"
                              : !n.is_read
                                ? "bg-[#1D4ED8]"
                                : "bg-[#94A3B8]"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => void openNotice(n)}
                          className={`w-full rounded-xl border p-3 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                            n.priority === "emergency"
                              ? "border-[#FECACA] bg-[#FEF2F2] hover:border-[#F87171]"
                              : "border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#CBD5E1] hover:bg-white"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="truncate text-xs font-bold text-[#0B1F3A]">
                              {n.title}
                            </p>
                            {n.priority === "emergency" && (
                              <Badge tone="danger">
                                {t("notices.emergencyBadge")}
                              </Badge>
                            )}
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs text-[#475569]">
                            {n.body}
                          </p>
                          <p className="mt-1.5 text-[11px] text-[#64748B]">
                            {formatDateTime(n.created_at)}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="pt-1">
                  <Link
                    to="/student/notices"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
                  >
                    <span>{t("studentDash.viewAll")}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </Card>
            </div>

            {/* Assignments Grid */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[#0B1F3A]">
                  {t("studentDash.assignmentsHeading")}
                </h3>
                <Link
                  to="/student/assignments"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
                >
                  <span>{t("studentDash.viewAll")}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {assignments.length === 0 ? (
                <p className="text-xs text-[#64748B]">
                  {t("studentDash.noUpcomingAssignments")}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {assignments.slice(0, 6).map((a) => (
                    <Link
                      key={a.id}
                      to="/student/assignments"
                      className="card-hover block space-y-2 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 hover:bg-white"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Badge tone="navy">{a.course_code}</Badge>
                        {renderDeadlineBadge(a)}
                      </div>
                      <p className="text-sm font-bold text-[#0B1F3A]">
                        {a.title}
                      </p>
                      <p className="line-clamp-2 text-xs text-[#475569]">
                        {a.description}
                      </p>
                      <p className="text-[11px] font-medium text-[#64748B]">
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
          className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <Card className="max-h-[85vh] w-full max-w-lg space-y-4 overflow-y-auto p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3.5">
              <div className="space-y-1.5">
                <div className="flex flex-wrap gap-1.5">
                  {selectedNotice.priority === "emergency" && (
                    <Badge tone="danger">{t("notices.emergencyBadge")}</Badge>
                  )}
                  <Badge tone="amber">{selectedNotice.category}</Badge>
                </div>
                <h2
                  id="dash-notice-modal-title"
                  className="text-lg font-bold text-[#0B1F3A]"
                >
                  {selectedNotice.title}
                </h2>
              </div>
              <button
                type="button"
                aria-label={t("common.close")}
                onClick={() => setSelectedNotice(null)}
                className="rounded-lg p-1.5 text-[#475569] hover:bg-[#F1F5F9] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="whitespace-pre-line text-sm leading-relaxed text-[#334155]">
              {selectedNotice.body}
            </p>

            {selectedNotice.priority === "emergency" && (
              <ListenButton
                text={`${selectedNotice.title}. ${selectedNotice.body}`}
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3 text-xs text-[#64748B]">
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
