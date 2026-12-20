import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { api } from "../services/api";
import type { MarkAllReadResponse, NotificationItem } from "../types/academics";
import { useAuth } from "./AuthContext";
import {
  browserNotificationPermission,
  requestBrowserNotificationPermission,
  shouldNotify,
  showBrowserNotification,
} from "../utils/browserNotifications";

export function resolveNotificationLink(notif: NotificationItem): string | null {
  switch (notif.type) {
    case "timetable_change":
      return "/student/timetable";
    case "low_attendance":
    case "critical_attendance":
      return "/student/attendance";
    case "emergency_notice":
      return notif.related_id
        ? `/student/notices?notice=${encodeURIComponent(notif.related_id)}`
        : "/student/notices";
    case "assignment_updated":
      return "/student/assignments";
    default:
      return null;
  }
}

interface NotificationContextValue {
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  error: boolean;
  refreshUnread: () => Promise<void>;
  loadNotifications: () => Promise<void>;
  markRead: (notifId: string) => Promise<void>;
  markAllRead: () => Promise<number>;
  enableBrowserNotifications: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { user, token } = useAuth();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const prevUnreadRef = useRef<number | null>(null);

  const refreshUnread = useCallback(async () => {
    if (!token || !user) return;
    try {
      const res = await api.get<{ unread_count: number }>(
        "/api/notifications/unread-count",
        { skipAuthRedirect: true }
      );
      const next = res.unread_count ?? 0;
      const prev = prevUnreadRef.current;
      prevUnreadRef.current = next;
      setUnreadCount(next);
      if (prev !== null && shouldNotify(prev, next, browserNotificationPermission())) {
        try {
          const list = await api.get<NotificationItem[]>("/api/notifications", { skipAuthRedirect: true });
          const newest = list.find((n) => !n.is_read);
          if (newest) {
            const link = resolveNotificationLink(newest);
            showBrowserNotification(newest.title || "Campus360", newest.body || "", link ? () => { window.location.assign(link); } : undefined);
          }
        } catch { /* in-app badge already updated */ }
      }
    } catch {
      // Silent fallback during background polling
    }
  }, [token, user]);

  const loadNotifications = useCallback(async () => {
    if (!token || !user) return;
    setLoading(true);
    setError(false);
    try {
      const list = await api.get<NotificationItem[]>("/api/notifications", {
        skipAuthRedirect: true,
      });
      setNotifications(list);
      const c = list.filter((n) => !n.is_read).length; prevUnreadRef.current = c; setUnreadCount(c);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [token, user]);

  const markRead = useCallback(async (notifId: string) => {
    const existing = notifications.find((n) => n.id === notifId);
    if (existing?.is_read) return;
    await api.post(`/api/notifications/${notifId}/read`, undefined, {
      skipAuthRedirect: true,
    });
    setNotifications((prev) =>
      prev.map((n) => (n.id === notifId ? { ...n, is_read: true } : n))
    );
    setUnreadCount((prev) => {
      if (existing) return Math.max(0, prev - 1);
      return prev;
    });
    void refreshUnread();
  }, [notifications, refreshUnread]);

  const markAllRead = useCallback(async (): Promise<number> => {
    const res = await api.post<MarkAllReadResponse>(
      "/api/notifications/read-all",
      undefined,
      { skipAuthRedirect: true }
    );
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    prevUnreadRef.current = res.unread_count ?? 0; setUnreadCount(res.unread_count ?? 0);
    return res.updated ?? 0;
  }, []);

  useEffect(() => {
    if (!token || !user) {
      setNotifications([]);
      setUnreadCount(0);
      prevUnreadRef.current = null;
      setError(false);
      return;
    }
    void refreshUnread();
    const timer = window.setInterval(() => {
      void refreshUnread();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [token, user, refreshUnread]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        loading,
        error,
        refreshUnread,
        loadNotifications,
        markRead,
        markAllRead,
        enableBrowserNotifications: async () => { await requestBrowserNotificationPermission(); },
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error("useNotifications must be used within NotificationProvider");
  }
  return ctx;
}
