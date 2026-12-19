import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckSquare,
  ClipboardList,
  Megaphone,
  Upload,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AppShell } from "../components/layout/AppShell";
import { Badge, Button, Card, Input, Spinner, useToast } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../services/api";
import type {
  AssignmentItem,
  AttendanceMarkResponse,
  SectionStudentAttendance,
  TimetableEntry,
  TimetableStatus,
} from "../types/academics";
import { getTodayShortDay } from "../utils/date";

type FacultyTab = "attendance" | "change" | "assignments" | "notice" | "tests";
interface FacultyClass {
  section: string;
  course_id: string;
  course_code: string;
  course_name: string;
  student_count: number;
}
interface ScheduledTest {
  id: string;
  course_code: string;
  title: string;
  test_date: string;
  start_time: string;
  section: string;
}

export function FacultyDashboardPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<FacultyTab>("attendance");
  const [timetable, setTimetable] = useState<TimetableEntry[]>([]);
  const [roster, setRoster] = useState<SectionStudentAttendance[]>([]);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Mark attendance state
  const [attCourseId, setAttCourseId] = useState("cs301");
  const [attDate, setAttDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [presenceMap, setPresenceMap] = useState<Record<string, boolean>>({});
  const [submittingAtt, setSubmittingAtt] = useState(false);
  const [attResult, setAttResult] = useState<AttendanceMarkResponse | null>(
    null
  );

  // Class change state
  const [selectedEntryId, setSelectedEntryId] = useState("");
  const [chgRoom, setChgRoom] = useState("");
  const [chgStart, setChgStart] = useState("");
  const [chgEnd, setChgEnd] = useState("");
  const [chgStatus, setChgStatus] = useState<TimetableStatus>("changed");
  const [chgReason, setChgReason] = useState("");
  const [submittingChange, setSubmittingChange] = useState(false);

  // Assignment create state
  const [assignCourseId, setAssignCourseId] = useState("cs301");
  const [assignTitle, setAssignTitle] = useState("");
  const [assignDesc, setAssignDesc] = useState("");
  const [assignDeadline, setAssignDeadline] = useState(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16)
  );
  const [submittingAssign, setSubmittingAssign] = useState(false);

  // Section notice state
  const [noticeTitle, setNoticeTitle] = useState("");
  const [noticeBody, setNoticeBody] = useState("");
  const [noticeCategory, setNoticeCategory] = useState("Academics");
  const [noticeTarget, setNoticeTarget] = useState("section:CSE-3A");
  const [submittingNotice, setSubmittingNotice] = useState(false);

  const [facultyClasses, setFacultyClasses] = useState<FacultyClass[]>([]);
  const [tests, setTests] = useState<ScheduledTest[]>([]);
  const [testCourseId, setTestCourseId] = useState("cs301");
  const [testTitle, setTestTitle] = useState("");
  const [testDate, setTestDate] = useState(() =>
    new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10)
  );
  const [notesTitle, setNotesTitle] = useState("");
  const [notesCourseId, setNotesCourseId] = useState("cs301");
  const [notesFile, setNotesFile] = useState<File | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tt, secRoster, assignList, classList, testList] = await Promise.all([
        api.get<TimetableEntry[]>("/api/timetable/me"),
        api.get<SectionStudentAttendance[]>("/api/attendance/section/CSE-3A"),
        api.get<AssignmentItem[]>("/api/assignments"),
        api.get<FacultyClass[]>("/api/faculty/classes"),
        api.get<ScheduledTest[]>("/api/tests"),
      ]);
      setFacultyClasses(classList);
      setTests(testList);
      setTimetable(tt);
      setRoster(secRoster);
      setAssignments(assignList);

      const initialPresence: Record<string, boolean> = {};
      for (const s of secRoster) {
        initialPresence[s.student_id] = true;
      }
      setPresenceMap(initialPresence);

      if (tt.length > 0) {
        setSelectedEntryId((prev) => prev || tt[0].id);
        setChgRoom((prev) => prev || tt[0].room_node_id);
        setChgStart((prev) => prev || tt[0].start_time);
        setChgEnd((prev) => prev || tt[0].end_time);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : t("facultyDash.loadError")
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const courses = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string }>();
    for (const e of timetable) {
      if (!map.has(e.course_id)) {
        map.set(e.course_id, {
          id: e.course_id,
          code: e.course_code,
          name: e.course_name,
        });
      }
    }
    return Array.from(map.values());
  }, [timetable]);

  const rosterChartData = useMemo(
    () =>
      roster.map((s) => ({
        name: s.name.split(" ")[0],
        fullName: s.name,
        percent: s.overall_percent,
        color:
          s.overall_percent >= 75
            ? "#059669"
            : s.overall_percent >= 65
              ? "#EA580C"
              : "#DC2626",
      })),
    [roster]
  );

  const avgRosterPercent = useMemo(() => {
    if (roster.length === 0) return 0;
    return Number(
      (
        roster.reduce((sum, s) => sum + s.overall_percent, 0) / roster.length
      ).toFixed(1)
    );
  }, [roster]);

  const todayKey = getTodayShortDay();
  const todaysClasses = timetable.filter((e) => e.day_of_week === todayKey);
  const below75Count = roster.filter((s) => s.overall_percent < 75).length;
  const totalStudents = facultyClasses.reduce((s, c) => s + c.student_count, 0);

  const markAll = (present: boolean) => {
    const next: Record<string, boolean> = {};
    for (const s of roster) next[s.student_id] = present;
    setPresenceMap(next);
  };

  const handleSubmitAttendance = async () => {
    if (!attCourseId || roster.length === 0 || submittingAtt) return;
    setSubmittingAtt(true);
    try {
      const res = await api.post<AttendanceMarkResponse>(
        "/api/attendance/mark",
        {
          course_id: attCourseId,
          date: attDate,
          records: roster.map((s) => ({
            student_id: s.student_id,
            present: Boolean(presenceMap[s.student_id]),
          })),
        }
      );
      setAttResult(res);
      showToast(
        t("facultyDash.attendanceSuccess", {
          inserted: res.inserted,
          updated: res.updated,
        }),
        "success"
      );
      if (res.newly_below_75_notified > 0) {
        showToast(
          t("facultyDash.lowAttendanceNotified", {
            count: res.newly_below_75_notified,
          }),
          "info"
        );
      }
      const updatedRoster = await api.get<SectionStudentAttendance[]>(
        "/api/attendance/section/CSE-3A"
      );
      setRoster(updatedRoster);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("facultyDash.loadError"),
        "error"
      );
    } finally {
      setSubmittingAtt(false);
    }
  };

  const handleEntrySelect = (entryId: string) => {
    setSelectedEntryId(entryId);
    const found = timetable.find((e) => e.id === entryId);
    if (found) {
      setChgRoom(found.room_node_id);
      setChgStart(found.start_time);
      setChgEnd(found.end_time);
    }
  };

  const handleClassChange = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedEntryId || submittingChange) return;
    setSubmittingChange(true);
    try {
      const updated = await api.post<TimetableEntry>("/api/timetable/change", {
        entry_id: selectedEntryId,
        room_node_id: chgRoom || undefined,
        start_time: chgStart || undefined,
        end_time: chgEnd || undefined,
        status: chgStatus,
        reason: chgReason.trim() || undefined,
      });
      setTimetable((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      showToast(t("facultyDash.changeSuccess"), "success");
      setChgReason("");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("facultyDash.loadError"),
        "error"
      );
    } finally {
      setSubmittingChange(false);
    }
  };

  const handleCreateAssignment = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingAssign) return;
    setSubmittingAssign(true);
    try {
      const created = await api.post<AssignmentItem>("/api/assignments", {
        course_id: assignCourseId,
        title: assignTitle.trim(),
        description: assignDesc.trim(),
        deadline: new Date(assignDeadline).toISOString(),
      });
      setAssignments((prev) => [created, ...prev]);
      setAssignTitle("");
      setAssignDesc("");
      showToast(t("facultyDash.assignSuccess"), "success");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("facultyDash.loadError"),
        "error"
      );
    } finally {
      setSubmittingAssign(false);
    }
  };

  const handlePublishNotice = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingNotice) return;
    setSubmittingNotice(true);
    try {
      await api.post("/api/notices", {
        title: noticeTitle.trim(),
        body: noticeBody.trim(),
        category: noticeCategory.trim() || "Academics",
        priority: "normal",
        target: noticeTarget.trim() || "section:CSE-3A",
      });
      setNoticeTitle("");
      setNoticeBody("");
      showToast(t("facultyDash.noticeSuccess"), "success");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("facultyDash.loadError"),
        "error"
      );
    } finally {
      setSubmittingNotice(false);
    }
  };

  const handleScheduleTest = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.post<ScheduledTest>("/api/tests", {
        course_id: testCourseId,
        section: "CSE-3A",
        title: testTitle.trim(),
        description: "",
        test_date: testDate,
        start_time: "10:00",
        room_node_id: "academic-room-101",
      });
      setTests((prev) => [...prev, created]);
      setTestTitle("");
      showToast(t("final.success"), "success");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("facultyDash.loadError"),
        "error"
      );
    }
  };

  const handleUploadNotes = async (e: FormEvent) => {
    e.preventDefault();
    if (!notesFile) return;
    try {
      const fd = new FormData();
      fd.append("file", notesFile);
      fd.append("title", notesTitle.trim());
      fd.append("category", "Study Material");
      fd.append("doc_date", new Date().toISOString().slice(0, 10));
      fd.append("course_id", notesCourseId);
      fd.append("target", "department:CSE");
      await api.post("/api/documents/upload", fd);
      setNotesTitle("");
      setNotesFile(null);
      showToast(t("final.success"), "success");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("facultyDash.loadError"),
        "error"
      );
    }
  };

  const presentCount = roster.filter((s) => presenceMap[s.student_id]).length;

  return (
    <AppShell title={t("routes.faculty.title")}>
      <div className="space-y-6">
        {/* Deep Navy Faculty Hero */}
        <div className="hero-faculty relative overflow-hidden rounded-2xl p-6 shadow-[0_12px_32px_rgba(11,31,58,0.16)] sm:p-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-12 h-44 w-44 rounded-full bg-[#F5B700]/15 blur-2xl"
          />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#F5B700]">
                Faculty Portal
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                {t("facultyDash.greeting", { name: user?.name ?? "" })}
              </h2>
              <p className="mt-1 text-sm text-[#CBD5E1]">
                {t("routes.faculty.subtitle")}
              </p>
            </div>
            {user?.department && (
              <span className="rounded-full border border-[#F5B700]/40 bg-[#F5B700]/20 px-3.5 py-1.5 text-xs font-semibold text-[#FDE68A]">
                {t("facultyDash.departmentChip", { dept: user.department })}
              </span>
            )}
          </div>
        </div>

        {loading && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="skeleton h-28 rounded-2xl" />
              ))}
            </div>
            <div className="skeleton h-64 rounded-2xl" />
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#FECACA] bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
            <Button variant="ghost" onClick={() => void loadWorkspace()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && (
          <>
            {/* KPI Summary Row */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="card-hover">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                    Assigned Classes
                  </span>
                  <span className="icon-tile icon-tile-royal !h-9 !w-9">
                    <BookOpen className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2.5 text-3xl font-bold text-[#0B1F3A]">
                  {facultyClasses.length}
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  {totalStudents} total enrolled seats
                </p>
              </Card>

              <Card className="card-hover">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                    Section Attendance Avg
                  </span>
                  <span className="icon-tile icon-tile-emerald !h-9 !w-9">
                    <Users className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2.5 text-3xl font-bold text-[#0B1F3A]">
                  {roster.length > 0 ? `${avgRosterPercent}%` : "—"}
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  {below75Count} student(s) below 75%
                </p>
              </Card>

              <Card className="card-hover">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                    {t("facultyDash.todaysClasses")}
                  </span>
                  <span className="icon-tile icon-tile-navy !h-9 !w-9">
                    <Calendar className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2.5 text-3xl font-bold text-[#0B1F3A]">
                  {todaysClasses.length}
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  Day: {todayKey ?? "Sun"}
                </p>
              </Card>

              <Card className="card-hover">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                    Assignments &amp; Tests
                  </span>
                  <span className="icon-tile icon-tile-gold !h-9 !w-9">
                    <ClipboardList className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2.5 text-3xl font-bold text-[#0B1F3A]">
                  {assignments.length + tests.length}
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  {assignments.length} assignments · {tests.length} tests
                </p>
              </Card>
            </div>

            {/* Schedule + Real Student Attendance Distribution Chart */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <Card className="space-y-3 lg:col-span-5">
                <h3 className="flex items-center gap-2 text-base font-bold text-[#0B1F3A]">
                  <Calendar className="h-4 w-4 text-[#1D4ED8]" />
                  <span>
                    {t("facultyDash.todaysClasses")} ({todayKey ?? "Sun"})
                  </span>
                </h3>
                {todaysClasses.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5 text-center text-xs text-[#64748B]">
                    {t("facultyDash.noClassesToday")}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {todaysClasses.map((cls) => (
                      <div
                        key={cls.id}
                        className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-lg bg-[#0B1F3A] px-2 py-0.5 font-bold text-white">
                            {cls.start_time}–{cls.end_time}
                          </span>
                          <Badge
                            tone={cls.status === "scheduled" ? "success" : "orange"}
                          >
                            {t(`timetable.status.${cls.status}`)}
                          </Badge>
                        </div>
                        <p className="mt-2 text-sm font-bold text-[#0B1F3A]">
                          {cls.course_code} · {cls.course_name}
                        </p>
                        <p className="text-[#64748B]">
                          {cls.room_name || cls.room_node_id}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                <div className="pt-2">
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                    {t("final.assignedClasses")}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {facultyClasses.map((c) => (
                      <Badge key={`${c.section}-${c.course_id}`} tone="navy">
                        {c.section} · {c.course_code} · {c.student_count} students
                      </Badge>
                    ))}
                  </div>
                </div>
              </Card>

              <Card className="space-y-3 lg:col-span-7">
                <div>
                  <h3 className="text-base font-bold text-[#0B1F3A]">
                    Student Attendance Distribution (CSE-3A)
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Live roster percentages with 75% eligibility line
                  </p>
                </div>
                {rosterChartData.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#64748B]">
                    No section attendance records loaded yet.
                  </p>
                ) : (
                  <div className="h-[220px] w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={rosterChartData}
                        margin={{ top: 12, right: 12, left: -16, bottom: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="#E2E8F0"
                        />
                        <XAxis
                          dataKey="name"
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
                            fontSize: "12px",
                          }}
                          formatter={(val: unknown, _n: unknown, item: { payload?: { fullName?: string } }) => [
                            `${String(val)}%`,
                            item.payload?.fullName ?? "Student",
                          ]}
                        />
                        <ReferenceLine
                          y={75}
                          stroke="#F5B700"
                          strokeWidth={2}
                          strokeDasharray="5 4"
                        />
                        <Bar dataKey="percent" radius={[6, 6, 0, 0]} maxBarSize={48}>
                          {rosterChartData.map((entry) => (
                            <Cell key={entry.fullName} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Card>
            </div>

            {/* Action Tabs */}
            <div className="flex flex-wrap gap-2 rounded-2xl border border-[#E2E8F0] bg-white p-1.5 shadow-[0_1px_3px_rgba(11,31,58,0.03)]">
              {(
                [
                  ["attendance", "facultyDash.tabAttendance", CheckSquare],
                  ["change", "facultyDash.tabClassChange", Calendar],
                  ["assignments", "facultyDash.tabAssignments", BookOpen],
                  ["notice", "facultyDash.tabNotice", Megaphone],
                  ["tests", "final.testsTab", Upload],
                ] as const
              ).map(([key, labelKey, Icon]) => {
                const active = tab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? "bg-[#0B1F3A] text-white shadow-xs"
                        : "text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0B1F3A]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{t(labelKey)}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Bulk Mark Attendance */}
            {tab === "attendance" && (
              <Card className="space-y-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="att-course"
                      className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                    >
                      {t("facultyDash.courseLabel")}
                    </label>
                    <select
                      id="att-course"
                      value={attCourseId}
                      onChange={(e) => setAttCourseId(e.target.value)}
                      className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
                    >
                      {courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} · {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Input
                    label={t("facultyDash.dateLabel")}
                    type="date"
                    value={attDate}
                    onChange={(e) => setAttDate(e.target.value)}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="ghost"
                      className="px-3 py-1.5 text-xs"
                      onClick={() => markAll(true)}
                    >
                      {t("facultyDash.markAllPresent")}
                    </Button>
                    <Button
                      variant="ghost"
                      className="px-3 py-1.5 text-xs"
                      onClick={() => markAll(false)}
                    >
                      {t("facultyDash.clearAll")}
                    </Button>
                    <span className="text-xs font-semibold text-[#475569]">
                      {presentCount}/{roster.length} marked present
                    </span>
                  </div>
                  <Button
                    disabled={submittingAtt || roster.length === 0}
                    onClick={() => void handleSubmitAttendance()}
                  >
                    {submittingAtt ? (
                      <>
                        <Spinner size="sm" />
                        <span>{t("facultyDash.submitting")}</span>
                      </>
                    ) : (
                      <span>
                        {t("facultyDash.submitAttendance", {
                          count: roster.length,
                        })}
                      </span>
                    )}
                  </Button>
                </div>

                {attResult && attResult.newly_below_75_notified > 0 && (
                  <div className="flex items-center gap-2 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-3.5 py-2.5 text-xs font-medium text-[#9A3412]">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[#EA580C]" />
                    <span>
                      {t("facultyDash.lowAttendanceNotified", {
                        count: attResult.newly_below_75_notified,
                      })}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {roster.map((student) => {
                    const isPresent = Boolean(presenceMap[student.student_id]);
                    return (
                      <button
                        key={student.student_id}
                        type="button"
                        onClick={() =>
                          setPresenceMap((prev) => ({
                            ...prev,
                            [student.student_id]: !prev[student.student_id],
                          }))
                        }
                        aria-pressed={isPresent}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-3 text-left transition-all cursor-pointer ${
                          isPresent
                            ? "border-[#A7F3D0] bg-[#ECFDF5] hover:border-[#34D399]"
                            : "border-[#FECACA] bg-[#FEF2F2] hover:border-[#F87171]"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#0B1F3A]">
                            {student.name}
                          </p>
                          <p className="truncate text-[11px] text-[#475569]">
                            {student.email} · {student.overall_percent}%
                          </p>
                        </div>
                        <Badge tone={isPresent ? "success" : "danger"}>
                          {isPresent
                            ? t("facultyDash.present")
                            : t("facultyDash.absent")}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
              </Card>
            )}

            {/* Tab 2: Class Change */}
            {tab === "change" && (
              <Card>
                <form onSubmit={handleClassChange} className="space-y-4">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="chg-entry"
                      className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                    >
                      {t("facultyDash.entryLabel")}
                    </label>
                    <select
                      id="chg-entry"
                      value={selectedEntryId}
                      onChange={(e) => handleEntrySelect(e.target.value)}
                      className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
                    >
                      {timetable.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.day_of_week} {e.start_time} · {e.course_code} (
                          {e.room_node_id})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input
                      label={t("facultyDash.roomLabel")}
                      value={chgRoom}
                      onChange={(e) => setChgRoom(e.target.value)}
                    />
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="chg-status"
                        className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                      >
                        {t("facultyDash.statusLabel")}
                      </label>
                      <select
                        id="chg-status"
                        value={chgStatus}
                        onChange={(e) =>
                          setChgStatus(e.target.value as TimetableStatus)
                        }
                        className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
                      >
                        <option value="scheduled">
                          {t("timetable.status.scheduled")}
                        </option>
                        <option value="changed">
                          {t("timetable.status.changed")}
                        </option>
                        <option value="cancelled">
                          {t("timetable.status.cancelled")}
                        </option>
                      </select>
                    </div>
                    <Input
                      label={t("facultyDash.startTimeLabel")}
                      value={chgStart}
                      onChange={(e) => setChgStart(e.target.value)}
                    />
                    <Input
                      label={t("facultyDash.endTimeLabel")}
                      value={chgEnd}
                      onChange={(e) => setChgEnd(e.target.value)}
                    />
                  </div>

                  <Input
                    label={t("facultyDash.reasonLabel")}
                    value={chgReason}
                    onChange={(e) => setChgReason(e.target.value)}
                  />

                  <Button type="submit" disabled={submittingChange}>
                    {t("facultyDash.applyChange")}
                  </Button>
                </form>
              </Card>
            )}

            {/* Tab 3: Assignments */}
            {tab === "assignments" && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <Card>
                  <form onSubmit={handleCreateAssignment} className="space-y-4">
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="assign-course"
                        className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                      >
                        {t("facultyDash.courseLabel")}
                      </label>
                      <select
                        id="assign-course"
                        value={assignCourseId}
                        onChange={(e) => setAssignCourseId(e.target.value)}
                        className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
                      >
                        {courses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} · {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Input
                      label={t("facultyDash.assignTitle")}
                      required
                      value={assignTitle}
                      onChange={(e) => setAssignTitle(e.target.value)}
                    />
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="assign-desc"
                        className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                      >
                        {t("facultyDash.assignDesc")}
                      </label>
                      <textarea
                        id="assign-desc"
                        required
                        rows={3}
                        value={assignDesc}
                        onChange={(e) => setAssignDesc(e.target.value)}
                        className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0B1F3A]"
                      />
                    </div>
                    <Input
                      label={t("facultyDash.assignDeadline")}
                      type="datetime-local"
                      required
                      value={assignDeadline}
                      onChange={(e) => setAssignDeadline(e.target.value)}
                    />
                    <Button type="submit" disabled={submittingAssign}>
                      {t("facultyDash.createAssign")}
                    </Button>
                  </form>
                </Card>

                <Card className="space-y-3">
                  <h3 className="text-sm font-bold text-[#0B1F3A]">
                    {t("facultyDash.tabAssignments")}
                  </h3>
                  <div className="space-y-2.5">
                    {assignments.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Badge tone="navy">{a.course_code}</Badge>
                          <span className="text-xs text-[#64748B]">
                            {new Date(a.deadline).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm font-bold text-[#0B1F3A]">
                          {a.title}
                        </p>
                        <p className="text-xs text-[#475569]">{a.description}</p>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>
            )}

            {/* Tab 4: Publish Section Notice */}
            {tab === "notice" && (
              <Card>
                <form onSubmit={handlePublishNotice} className="space-y-4">
                  <Input
                    label={t("facultyDash.noticeTitle")}
                    required
                    value={noticeTitle}
                    onChange={(e) => setNoticeTitle(e.target.value)}
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input
                      label={t("facultyDash.noticeCategory")}
                      required
                      value={noticeCategory}
                      onChange={(e) => setNoticeCategory(e.target.value)}
                    />
                    <Input
                      label={t("facultyDash.noticeTarget")}
                      required
                      value={noticeTarget}
                      onChange={(e) => setNoticeTarget(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="fac-notice-body"
                      className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                    >
                      {t("facultyDash.noticeBody")}
                    </label>
                    <textarea
                      id="fac-notice-body"
                      required
                      rows={4}
                      value={noticeBody}
                      onChange={(e) => setNoticeBody(e.target.value)}
                      className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0B1F3A]"
                    />
                  </div>
                  <Button type="submit" disabled={submittingNotice}>
                    {t("facultyDash.publishNotice")}
                  </Button>
                </form>
              </Card>
            )}

            {/* Tab 5: Schedule Tests & Upload Study Material */}
            {tab === "tests" && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <Card>
                  <form onSubmit={handleScheduleTest} className="space-y-4">
                    <h3 className="text-base font-bold text-[#0B1F3A]">
                      {t("final.scheduleTest")}
                    </h3>
                    <Input
                      label={t("final.testTitle")}
                      required
                      value={testTitle}
                      onChange={(e) => setTestTitle(e.target.value)}
                    />
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-1.5">
                        <label
                          htmlFor="test-course"
                          className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                        >
                          {t("facultyDash.courseLabel")}
                        </label>
                        <select
                          id="test-course"
                          value={testCourseId}
                          onChange={(e) => setTestCourseId(e.target.value)}
                          className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
                        >
                          {courses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.code} · {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Input
                        label={t("final.testDate")}
                        type="date"
                        required
                        value={testDate}
                        onChange={(e) => setTestDate(e.target.value)}
                      />
                    </div>
                    <Button type="submit">{t("final.scheduleTest")}</Button>
                    <ul className="space-y-1.5 pt-2 text-xs text-[#475569]">
                      {tests.map((x) => (
                        <li
                          key={x.id}
                          className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"
                        >
                          <strong className="text-[#0B1F3A]">
                            {x.test_date}
                          </strong>{" "}
                          · {x.course_code} · {x.title} ({x.section})
                        </li>
                      ))}
                    </ul>
                  </form>
                </Card>

                <Card>
                  <form onSubmit={handleUploadNotes} className="space-y-4">
                    <h3 className="text-base font-bold text-[#0B1F3A]">
                      {t("final.uploadNotes")}
                    </h3>
                    <Input
                      label={t("final.notesTitle")}
                      required
                      value={notesTitle}
                      onChange={(e) => setNotesTitle(e.target.value)}
                    />
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="notes-course"
                        className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                      >
                        {t("facultyDash.courseLabel")}
                      </label>
                      <select
                        id="notes-course"
                        value={notesCourseId}
                        onChange={(e) => setNotesCourseId(e.target.value)}
                        className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
                      >
                        {courses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} · {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="notes-file"
                        className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                      >
                        {t("final.chooseFile")}
                      </label>
                      <input
                        id="notes-file"
                        type="file"
                        accept=".pdf,.txt,.md"
                        required
                        onChange={(e) =>
                          setNotesFile(e.target.files?.[0] ?? null)
                        }
                        className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-3 py-3 text-xs text-[#0B1F3A]"
                      />
                    </div>
                    <Button type="submit">
                      <Upload className="h-4 w-4" />
                      <span>{t("final.publish")}</span>
                    </Button>
                  </form>
                </Card>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
