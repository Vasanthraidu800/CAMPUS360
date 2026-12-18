export type DayShort = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat";
export type DayWithSun = DayShort | "Sun";

export const WEEK_DAYS: DayShort[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function getTodayDay(): DayWithSun {
  const jsDay = new Date().getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  if (jsDay === 0) return "Sun";
  return WEEK_DAYS[jsDay - 1];
}

export function getTodayShortDay(): DayShort | null {
  const day = getTodayDay();
  return day === "Sun" ? null : day;
}

export type DeadlineKind =
  | "completed"
  | "overdue"
  | "due_today"
  | "due_tomorrow"
  | "upcoming";

export interface DeadlineInfo {
  kind: DeadlineKind;
  diffMs: number;
  calendarDays: number;
  hoursRemaining: number;
  minutesRemaining: number;
  overdueLabel: string;
}

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function getDeadlineInfo(
  isoDeadline: string,
  isCompleted = false,
  now: Date = new Date()
): DeadlineInfo {
  const target = new Date(isoDeadline);
  const diffMs = target.getTime() - now.getTime();
  const todayStart = startOfLocalDay(now).getTime();
  const targetStart = startOfLocalDay(target).getTime();
  const calendarDays = Math.round((targetStart - todayStart) / 86_400_000);

  if (isCompleted) {
    return {
      kind: "completed",
      diffMs,
      calendarDays,
      hoursRemaining: 0,
      minutesRemaining: 0,
      overdueLabel: "",
    };
  }

  // Strictly negative diff is ALWAYS overdue (even 1 second late — avoids Math.ceil(-0) bug)
  if (diffMs < 0) {
    const absMins = Math.max(1, Math.ceil(Math.abs(diffMs) / 60_000));
    const overdueDays = Math.floor(absMins / (60 * 24));
    const overdueHours = Math.floor((absMins % (60 * 24)) / 60);
    const overdueMins = absMins % 60;
    let overdueLabel = `${overdueMins}m`;
    if (overdueDays > 0) overdueLabel = `${overdueDays}d ${overdueHours}h`;
    else if (overdueHours > 0) overdueLabel = `${overdueHours}h ${overdueMins}m`;
    return {
      kind: "overdue",
      diffMs,
      calendarDays,
      hoursRemaining: 0,
      minutesRemaining: 0,
      overdueLabel,
    };
  }

  const totalMins = Math.max(0, Math.floor(diffMs / 60_000));
  const hoursRemaining = Math.floor(totalMins / 60);
  const minutesRemaining = totalMins % 60;

  if (calendarDays <= 0) {
    return {
      kind: "due_today",
      diffMs,
      calendarDays: 0,
      hoursRemaining,
      minutesRemaining,
      overdueLabel: "",
    };
  }

  if (calendarDays === 1) {
    return {
      kind: "due_tomorrow",
      diffMs,
      calendarDays: 1,
      hoursRemaining,
      minutesRemaining,
      overdueLabel: "",
    };
  }

  return {
    kind: "upcoming",
    diffMs,
    calendarDays,
    hoursRemaining,
    minutesRemaining,
    overdueLabel: "",
  };
}

export function isSameLocalDay(isoDate: string, now: Date = new Date()): boolean {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function formatLocalDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateOnly(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
