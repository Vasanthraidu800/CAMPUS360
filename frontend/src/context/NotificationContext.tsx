import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { api } from "../services/api";
import type { MarkAllReadResponse, NotificationItem } from "../types/academics";
import { useAuth } from "./AuthContext";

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
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { user, token } = useAuth();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const refreshUnread = useCallback(async () => {
    if (!token || !user) return;
    try {
      const res = await api.get<{ unread_count: number }>(
        "/api/notifications/unread-count",
        { skipAuthRedirect: true }
      );
      setUnreadCount(res.unread_count ?? 0);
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
      setUnreadCount(list.filter((n) => !n.is_read).length);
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
    setUnreadCount(res.unread_count ?? 0);
    return res.updated ?? 0;
  }, []);

  useEffect(() => {
    if (!token || !user) {
      setNotifications([]);
      setUnreadCount(0);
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
