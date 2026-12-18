export type DayShort = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat";

export const WEEK_DAYS: DayShort[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function getTodayShortDay(): DayShort {
  const jsDay = new Date().getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  if (jsDay >= 1 && jsDay <= 6) {
    return WEEK_DAYS[jsDay - 1];
  }
  return "Mon";
}

export function getDeadlineDiffDays(isoDeadline: string): number {
  const now = new Date();
  const target = new Date(isoDeadline);
  const diffMs = target.getTime() - now.getTime();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}
