import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckSquare,
  Megaphone,
} from "lucide-react";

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

type FacultyTab = "attendance" | "change" | "assignments" | "notice";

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

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tt, secRoster, assignList] = await Promise.all([
        api.get<TimetableEntry[]>("/api/timetable/me"),
        api.get<SectionStudentAttendance[]>("/api/attendance/section/CSE-3A"),
        api.get<AssignmentItem[]>("/api/assignments"),
      ]);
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

  const todayKey = getTodayShortDay();
  const todaysClasses = timetable.filter((e) => e.day_of_week === todayKey);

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

  return (
    <AppShell title={t("routes.faculty.title")}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-[#0B1F3A]">
              {t("facultyDash.greeting", { name: user?.name ?? "" })}
            </h2>
            <p className="text-sm text-[#334155]">
              {t("routes.faculty.subtitle")}
            </p>
          </div>
          {user?.department && (
            <Badge tone="navy">
              {t("facultyDash.departmentChip", { dept: user.department })}
            </Badge>
          )}
        </div>

        {loading && (
          <Card className="h-64 animate-pulse bg-[#0B1F3A]/5">
            <div className="h-full w-full" />
          </Card>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
            <Button variant="ghost" onClick={() => void loadWorkspace()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && (
          <>
            {/* Today's Classes Strip */}
            <Card className="space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#0B1F3A]">
                <Calendar className="h-4 w-4 text-[#F59E0B]" />
                <span>
                  {t("facultyDash.todaysClasses")} ({todayKey})
                </span>
              </h3>
              {todaysClasses.length === 0 ? (
                <p className="text-xs text-[#475569]">
                  {t("facultyDash.noClassesToday")}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {todaysClasses.map((cls) => (
                    <div
                      key={cls.id}
                      className="rounded-xl border border-[#0B1F3A]/10 bg-[#F8F7F4] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#0B1F3A]">
                          {cls.start_time}–{cls.end_time}
                        </span>
                        <Badge tone={cls.status === "scheduled" ? "neutral" : "amber"}>
                          {t(`timetable.status.${cls.status}`)}
                        </Badge>
                      </div>
                      <p className="mt-1 font-semibold text-[#0B1F3A]">
                        {cls.course_code} · {cls.course_name}
                      </p>
                      <p className="text-[#475569]">{cls.room_node_id}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Action Tabs */}
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["attendance", "facultyDash.tabAttendance", CheckSquare],
                  ["change", "facultyDash.tabClassChange", Calendar],
                  ["assignments", "facultyDash.tabAssignments", BookOpen],
                  ["notice", "facultyDash.tabNotice", Megaphone],
                ] as const
              ).map(([key, labelKey, Icon]) => {
                const active = tab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                      active
                        ? "border-[#0B1F3A] bg-[#0B1F3A] text-white"
                        : "border-[#0B1F3A]/15 bg-white text-[#0B1F3A] hover:bg-[#0B1F3A]/5"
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
              <Card className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="att-course"
                      className="text-sm font-medium text-[#0B1F3A]"
                    >
                      {t("facultyDash.courseLabel")}
                    </label>
                    <select
                      id="att-course"
                      value={attCourseId}
                      onChange={(e) => setAttCourseId(e.target.value)}
                      className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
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

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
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
                  <div className="flex items-center gap-2 rounded-xl border border-[#F59E0B] bg-[#FFFBEB] px-3.5 py-2.5 text-xs font-medium text-[#78350F]">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" />
                    <span>
                      {t("facultyDash.lowAttendanceNotified", {
                        count: attResult.newly_below_75_notified,
                      })}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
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
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                          isPresent
                            ? "border-[#22C55E]/40 bg-[#F0FDF4]"
                            : "border-[#EF4444]/40 bg-[#FEF2F2]"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[#0B1F3A]">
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
                      className="text-sm font-medium text-[#0B1F3A]"
                    >
                      {t("facultyDash.entryLabel")}
                    </label>
                    <select
                      id="chg-entry"
                      value={selectedEntryId}
                      onChange={(e) => handleEntrySelect(e.target.value)}
                      className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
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
                        className="text-sm font-medium text-[#0B1F3A]"
                      >
                        {t("facultyDash.statusLabel")}
                      </label>
                      <select
                        id="chg-status"
                        value={chgStatus}
                        onChange={(e) =>
                          setChgStatus(e.target.value as TimetableStatus)
                        }
                        className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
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
                        className="text-sm font-medium text-[#0B1F3A]"
                      >
                        {t("facultyDash.courseLabel")}
                      </label>
                      <select
                        id="assign-course"
                        value={assignCourseId}
                        onChange={(e) => setAssignCourseId(e.target.value)}
                        className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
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
                        className="text-sm font-medium text-[#0B1F3A]"
                      >
                        {t("facultyDash.assignDesc")}
                      </label>
                      <textarea
                        id="assign-desc"
                        required
                        rows={3}
                        value={assignDesc}
                        onChange={(e) => setAssignDesc(e.target.value)}
                        className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2 text-sm text-[#0B1F3A]"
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
                  <h3 className="text-sm font-semibold text-[#0B1F3A]">
                    {t("facultyDash.tabAssignments")}
                  </h3>
                  <div className="space-y-2.5">
                    {assignments.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-xl border border-[#0B1F3A]/10 bg-[#F8F7F4] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Badge tone="amber">{a.course_code}</Badge>
                          <span className="text-xs text-[#475569]">
                            {new Date(a.deadline).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-[#0B1F3A]">
                          {a.title}
                        </p>
                        <p className="text-xs text-[#334155]">{a.description}</p>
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
                      className="text-sm font-medium text-[#0B1F3A]"
                    >
                      {t("facultyDash.noticeBody")}
                    </label>
                    <textarea
                      id="fac-notice-body"
                      required
                      rows={4}
                      value={noticeBody}
                      onChange={(e) => setNoticeBody(e.target.value)}
                      className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2 text-sm text-[#0B1F3A]"
                    />
                  </div>
                  <Button type="submit" disabled={submittingNotice}>
                    {t("facultyDash.publishNotice")}
                  </Button>
                </form>
              </Card>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
