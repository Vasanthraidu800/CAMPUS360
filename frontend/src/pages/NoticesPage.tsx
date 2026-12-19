import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Megaphone, X } from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { Badge, Button, Card, EmptyState, ListenButton } from "../components/ui";
import { api, ApiError } from "../services/api";
import type { NoticeItem } from "../types/academics";
import { formatDateTime, isSameLocalDay } from "../utils/date";

export function NoticesPage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [categoryFilter, setCategoryFilter] = useState("__all__");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedNotice, setSelectedNotice] = useState<NoticeItem | null>(null);
  const [events, setEvents] = useState<{id:string;kind:string;title:string;event_date:string;venue:string}[]>([]);

  const loadNotices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, ev] = await Promise.all([
        api.get<NoticeItem[]>("/api/notices"),
        api.get<{id:string;kind:string;title:string;event_date:string;venue:string}[]>("/api/events"),
      ]);
      setNotices(data);
      setEvents(ev);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : t("notices.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadNotices();
  }, [loadNotices]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const n of notices) {
      if (n.category) set.add(n.category);
    }
    return Array.from(set).sort();
  }, [notices]);

  const orderedNotices = useMemo(() => {
    const list =
      categoryFilter === "__all__"
        ? notices
        : categoryFilter === "__today__"
          ? notices.filter((n) => isSameLocalDay(n.created_at))
          : notices.filter((n) => n.category === categoryFilter);
    // Pin emergency notices at top, preserving chronological order within group
    return [...list].sort((a, b) => {
      if (a.priority === b.priority) {
        return (
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
      }
      return a.priority === "emergency" ? -1 : 1;
    });
  }, [notices, categoryFilter]);

  const openNotice = useCallback(async (notice: NoticeItem) => {
    setSelectedNotice(notice);
    if (!notice.is_read) {
      try {
        await api.post(`/api/notices/${notice.id}/read`);
        setNotices((prev) =>
          prev.map((n) => (n.id === notice.id ? { ...n, is_read: true } : n))
        );
        setSelectedNotice({ ...notice, is_read: true });
      } catch {
        // Keep modal open even if receipt mark fails
      }
    }
  }, []);

  // Auto-open notice when deep-linked via /student/notices?notice=<id>
  useEffect(() => {
    const noticeId = searchParams.get("notice");
    if (!noticeId || notices.length === 0) return;
    const match = notices.find((n) => n.id === noticeId);
    if (match) {
      void openNotice(match);
    }
  }, [searchParams, notices, openNotice]);

  return (
    <AppShell title={t("routes.notices.title")}>
      <div className="space-y-5">
        <p className="text-sm text-[#5B5E7A]">
          {t("routes.notices.subtitle")}
        </p>

        {events.length > 0 && (
          <Card className="space-y-2">
            <h2 className="text-sm font-semibold text-[#202344]">{t("final.eventsTitle")}</h2>
            <ul className="space-y-1 text-xs text-[#5B5E7A]">
              {events.map((e) => <li key={e.id}>{e.event_date} · {e.kind === "holiday" ? t("final.holiday") : t("final.event")} · {e.title}{e.venue ? ` · ${e.venue}` : ""}</li>)}
            </ul>
          </Card>
        )}
        {/* Category Filter */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCategoryFilter("__all__")}
            className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer ${
              categoryFilter === "__all__"
                ? "border-[#5146E5] bg-[#5146E5] text-white shadow-[0_4px_14px_rgba(81,70,229,0.25)]"
                : "border-[#E4E2F5] bg-white text-[#202344]"
            }`}
          >
            {t("notices.allCategories")}
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter("__today__")}
            className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer ${
              categoryFilter === "__today__"
                ? "border-[#5146E5] bg-[#5146E5] text-white shadow-[0_4px_14px_rgba(81,70,229,0.25)]"
                : "border-[#E4E2F5] bg-white text-[#202344]"
            }`}
          >
            {t("notices.todayOnly")}
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer ${
                categoryFilter === cat
                  ? "border-[#5146E5] bg-[#5146E5] text-white shadow-[0_4px_14px_rgba(81,70,229,0.25)]"
                  : "border-[#E4E2F5] bg-white text-[#202344]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {loading && (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <Card key={n} className="h-24 animate-pulse bg-[#F1F0FA]">
                <div className="h-full w-full" />
              </Card>
            ))}
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
            <Button variant="ghost" onClick={() => void loadNotices()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && orderedNotices.length === 0 && (
          <EmptyState
            icon={<Megaphone className="h-5 w-5" />}
            title={t("notices.emptyTitle")}
            description={t("notices.emptyDescription")}
          />
        )}

        {!loading && !error && orderedNotices.length > 0 && (
          <div className="space-y-3">
            {orderedNotices.map((n) => {
              const isEmergency = n.priority === "emergency";
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => void openNotice(n)}
                  className={`w-full text-left rounded-2xl border p-4 sm:p-5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5146E5] ${
                    isEmergency
                      ? "border-[#EF4444]/60 bg-[#FEF2F2] hover:border-[#DC2626]"
                      : "border-[#E4E2F5] bg-white hover:border-[#C9C3FF]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {!n.is_read && (
                        <span
                          aria-label={t("notices.unreadBadge")}
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#5146E5]"
                        />
                      )}
                      {isEmergency && (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" />
                      )}
                      <h2 className="truncate text-base font-semibold text-[#202344]">
                        {n.title}
                      </h2>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isEmergency && (
                        <Badge tone="danger">
                          {t("notices.emergencyBadge")}
                        </Badge>
                      )}
                      <Badge tone="neutral">{n.category}</Badge>
                      <Badge tone={n.is_read ? "neutral" : "amber"}>
                        {n.is_read
                          ? t("notices.readBadge")
                          : t("notices.unreadBadge")}
                      </Badge>
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm text-[#5B5E7A]">
                    {n.body}
                  </p>
                  <p className="mt-2 text-xs text-[#8A8DA8]">
                    {formatDateTime(n.created_at)}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Notice Detail Modal */}
      {selectedNotice && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="notice-modal-title"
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
                  id="notice-modal-title"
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
              <div>
                <ListenButton
                  text={`${selectedNotice.title}. ${selectedNotice.body}`}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E2F5] pt-3 text-xs text-[#6B6E8A]">
              <span>
                {t("notices.postedBy", { role: selectedNotice.author_role })}
              </span>
              <span>
                {t("notices.targetLabel", { target: selectedNotice.target })}
              </span>
              <span>{formatDateTime(selectedNotice.created_at)}</span>
            </div>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
