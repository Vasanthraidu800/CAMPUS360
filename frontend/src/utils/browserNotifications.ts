// Browser notifications (Web Notifications API) — NOT FCM/push.
// Delivery happens only while the app tab is open, driven by the
// 15s in-app polling in NotificationContext. Real push would need
// FCM + a service worker + backend send; see docs/NOTIFICATIONS.md.
export type BrowserNotificationPermission = NotificationPermission | "unsupported";

export function browserNotificationPermission(): BrowserNotificationPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermission> {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  if (Notification.permission !== "default") return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/** Pure decision helper (unit-tested): notify only on a genuine increase. */
export function shouldNotify(previousUnread: number, nextUnread: number, permission: BrowserNotificationPermission): boolean {
  return permission === "granted" && nextUnread > previousUnread;
}

export function showBrowserNotification(title: string, body: string, onClick?: () => void): boolean {
  if (browserNotificationPermission() !== "granted") return false;
  try {
    const n = new Notification(title, { body, tag: "campus360-notification" });
    if (onClick) n.onclick = () => { window.focus(); onClick(); n.close(); };
    return true;
  } catch {
    return false;
  }
}
