import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Megaphone } from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { Badge, Button, Card, Input, useToast } from "../components/ui";
import { api, ApiError } from "../services/api";
import type { NoticeItem, NoticeReceipts } from "../types/academics";

export function ManagementNoticesPage() {
  const { t } = useTranslation();
  const { showToast } = useToast();

  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [receiptsMap, setReceiptsMap] = useState<Record<string, NoticeReceipts>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState("General");
  const [target, setTarget] = useState("all");
  const [isEmergency, setIsEmergency] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const loadNotices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.get<NoticeItem[]>("/api/notices");
      setNotices(list);

      const recEntries = await Promise.all(
        list.map(async (n) => {
          try {
            const r = await api.get<NoticeReceipts>(`/api/notices/${n.id}/receipts`);
            return [n.id, r] as const;
          } catch {
            return null;
          }
        })
      );
      const map: Record<string, NoticeReceipts> = {};
      for (const e of recEntries) {
        if (e) map[e[0]] = e[1];
      }
      setReceiptsMap(map);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : t("notices.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadNotices();
  }, [loadNotices]);

  const handlePublish = async (e: FormEvent) => {
    e.preventDefault();
    if (publishing) return;
    if (isEmergency && !window.confirm(t("mgmtNotices.confirmEmergency"))) {
      return;
    }

    setPublishing(true);
    try {
      const created = await api.post<NoticeItem>("/api/notices", {
        title: title.trim(),
        body: body.trim(),
        category: category.trim() || "General",
        priority: isEmergency ? "emergency" : "normal",
        target,
      });
      setNotices((prev) => [created, ...prev]);
      setTitle("");
      setBody("");
      setIsEmergency(false);
      showToast(t("mgmtNotices.publishedSuccess"), "success");
      try {
        const rec = await api.get<NoticeReceipts>(
          `/api/notices/${created.id}/receipts`
        );
        setReceiptsMap((prev) => ({ ...prev, [created.id]: rec }));
      } catch {
        // Ignore receipt fetch error
      }
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("notices.loadError"),
        "error"
      );
    } finally {
      setPublishing(false);
    }
  };

  return (
    <AppShell title={t("routes.managementNotices.title")}>
      <div className="space-y-6">
        <p className="text-sm text-(--ink-2)">
          {t("routes.managementNotices.subtitle")}
        </p>

        <Card>
          <h2 className="flex items-center gap-2 text-base font-semibold text-(--ink)">
            <Megaphone className="h-4 w-4 text-(--accent)" />
            <span>{t("mgmtNotices.formTitle")}</span>
          </h2>
          <form onSubmit={handlePublish} className="mt-4 space-y-4">
            <Input
              label={t("mgmtNotices.titleLabel")}
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label={t("mgmtNotices.categoryLabel")}
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="notice-target-select"
                  className="text-sm font-medium text-(--ink)"
                >
                  {t("mgmtNotices.targetLabel")}
                </label>
                <select
                  id="notice-target-select"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  className="rounded-xl border border-(--line) bg-(--surface) px-3 py-2.5 text-sm text-(--ink)"
                >
                  <option value="all">{t("mgmtNotices.targetAll")}</option>
                  <option value="section:CSE-3A">
                    {t("mgmtNotices.targetSection")}
                  </option>
                  <option value="department:CSE">
                    {t("mgmtNotices.targetDept")}
                  </option>
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="mgmt-notice-body"
                className="text-sm font-medium text-(--ink)"
              >
                {t("mgmtNotices.bodyLabel")}
              </label>
              <textarea
                id="mgmt-notice-body"
                required
                rows={4}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="rounded-xl border border-(--line) bg-(--surface) px-3 py-2 text-sm text-(--ink)"
              />
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border border-[#EF4444]/30 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)] p-3 text-xs font-medium text-(--danger-text) cursor-pointer">
              <input
                type="checkbox"
                checked={isEmergency}
                onChange={(e) => setIsEmergency(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#DC2626]"
              />
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {t("mgmtNotices.emergencyToggle")}
              </span>
            </label>

            <Button type="submit" disabled={publishing}>
              {t("mgmtNotices.publishBtn")}
            </Button>
          </form>
        </Card>

        {loading && (
          <Card className="h-40 animate-pulse bg-(--tint)">
            <div className="h-full w-full" />
          </Card>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)]">
            <p className="text-sm font-medium text-(--danger-text)">{error}</p>
            <Button variant="ghost" onClick={() => void loadNotices()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && (
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-(--ink)">
              {t("mgmtNotices.receiptsHeading")}
            </h2>
            <div className="space-y-3">
              {notices.map((n) => {
                const rec = receiptsMap[n.id];
                return (
                  <div
                    key={n.id}
                    className={`rounded-xl border p-4 space-y-2 ${
                      n.priority === "emergency"
                        ? "border-[#EF4444]/50 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)]"
                        : "border-(--line) bg-(--bg)"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-(--ink)">
                        {n.title}
                      </h3>
                      <div className="flex items-center gap-1.5">
                        {n.priority === "emergency" && (
                          <Badge tone="danger">
                            {t("notices.emergencyBadge")}
                          </Badge>
                        )}
                        <Badge tone="neutral">{n.target}</Badge>
                      </div>
                    </div>
                    <p className="text-xs text-(--ink-2)">{n.body}</p>
                    {rec && (
                      <div className="space-y-1 pt-1">
                        <div className="h-2 w-full overflow-hidden rounded-full bg-(--tint-2)">
                          <div
                            className="h-full bg-[#16A34A]"
                            style={{ width: `${Math.min(100, rec.percent_read)}%` }}
                          />
                        </div>
                        <p className="text-xs font-medium text-(--ink-2)">
                          {t("mgmtDash.receiptsLabel", {
                            read: rec.read_count,
                            total: rec.total_targeted,
                            pct: rec.percent_read,
                          })}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
