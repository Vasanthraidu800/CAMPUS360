import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  Bell,
  CheckCheck,
  CheckCircle2,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  useToast,
} from "../components/ui";
import {
  resolveNotificationLink,
  useNotifications,
} from "../context/NotificationContext";
import type { NotificationItem } from "../types/academics";
import { formatDateTime } from "../utils/date";

type ReadFilter = "all" | "unread" | "read";

function typeTone(type: string): "danger" | "amber" | "navy" | "neutral" {
  if (type === "emergency_notice" || type === "critical_attendance") return "danger";
  if (type === "low_attendance" || type === "timetable_change") return "amber";
  if (type === "assignment_updated") return "navy";
  return "neutral";
}

export function NotificationsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    notifications,
    unreadCount,
    loading,
    error,
    loadNotifications,
    markRead,
    markAllRead,
  } = useNotifications();

  const [filter, setFilter] = useState<ReadFilter>("all");
  const [busyAll, setBusyAll] = useState(false);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const filtered = useMemo(() => {
    if (filter === "unread") return notifications.filter((n) => !n.is_read);
    if (filter === "read") return notifications.filter((n) => n.is_read);
    return notifications;
  }, [notifications, filter]);

  const handleMarkOne = async (notif: NotificationItem) => {
    if (notif.is_read) return;
    try {
      await markRead(notif.id);
      showToast(t("notificationsPage.markedRead"), "success");
    } catch {
      showToast(t("notificationsPage.actionError"), "error");
    }
  };

  const handleOpen = async (notif: NotificationItem) => {
    if (!notif.is_read) {
      try {
        await markRead(notif.id);
      } catch {
        // Proceed with navigation
      }
    }
    const target = resolveNotificationLink(notif);
    if (target) navigate(target);
  };

  const handleMarkAll = async () => {
    if (busyAll || unreadCount === 0) return;
    setBusyAll(true);
    try {
      const updated = await markAllRead();
      showToast(
        t("notificationsPage.markedAllRead", { count: updated }),
        "success"
      );
    } catch {
      showToast(t("notificationsPage.actionError"), "error");
    } finally {
      setBusyAll(false);
    }
  };

  return (
    <AppShell title={t("routes.notifications.title")}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-(--ink-2)">
            {t("routes.notifications.subtitle")}
          </p>
          <Button
            variant="ghost"
            disabled={busyAll || unreadCount === 0}
            onClick={() => void handleMarkAll()}
          >
            <CheckCheck className="h-4 w-4" />
            <span>{t("notificationsPage.markAllRead")}</span>
          </Button>
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["all", t("notificationsPage.filterAll")],
              [
                "unread",
                `${t("notificationsPage.filterUnread")} (${unreadCount})`,
              ],
              ["read", t("notificationsPage.filterRead")],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              aria-pressed={filter === key}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                filter === key
                  ? "border-(--line-strong) bg-(--solid) text-white"
                  : "border-(--line) bg-(--surface) text-(--ink) hover:bg-(--tint)"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {loading && (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <Card key={n} className="h-24 animate-pulse bg-(--tint)">
                <div className="h-full w-full" />
              </Card>
            ))}
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)]">
            <p className="text-sm font-medium text-(--danger-text)">
              {t("notificationsPanel.loadError")}
            </p>
            <Button variant="ghost" onClick={() => void loadNotifications()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && filtered.length === 0 && (
          <EmptyState
            icon={<Bell className="h-5 w-5" />}
            title={t("notificationsPage.emptyTitle")}
            description={t("notificationsPanel.empty")}
          />
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className="space-y-3">
            {filtered.map((n) => {
              const dest = resolveNotificationLink(n);
              return (
                <Card
                  key={n.id}
                  className={`space-y-2.5 ${
                    n.is_read
                      ? "opacity-85"
                      : "border-(--accent)/70 bg-(--accent-soft)"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      {!n.is_read && (
                        <span
                          aria-label={t("notificationsPanel.unreadTag")}
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-(--accent)"
                        />
                      )}
                      <h2 className="text-sm font-semibold text-(--ink)">
                        {n.title}
                      </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={typeTone(n.type)}>
                        {t(`notificationsPage.types.${n.type}`, {
                          defaultValue: n.type.replace(/_/g, " "),
                        })}
                      </Badge>
                      <Badge tone={n.is_read ? "neutral" : "amber"}>
                        {n.is_read
                          ? t("notices.readBadge")
                          : t("notices.unreadBadge")}
                      </Badge>
                    </div>
                  </div>

                  <p className="whitespace-pre-line text-sm text-(--ink-2)">
                    {n.body}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--line) pt-2.5">
                    <span className="text-xs text-(--muted)">
                      {formatDateTime(n.created_at)}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {!n.is_read && (
                        <Button
                          variant="ghost"
                          className="min-h-8 px-2.5 py-1 text-xs"
                          onClick={() => void handleMarkOne(n)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{t("notificationsPage.markRead")}</span>
                        </Button>
                      )}
                      {dest && (
                        <Button
                          className="min-h-8 px-3 py-1 text-xs"
                          onClick={() => void handleOpen(n)}
                        >
                          <span>{t("notificationsPage.openRelated")}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
