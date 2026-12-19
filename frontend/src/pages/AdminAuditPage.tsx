import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShieldCheck } from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { Badge, Button, Card, EmptyState, Input } from "../components/ui";
import { api, ApiError } from "../services/api";
import type { AuditLogItem } from "../types/auth";

export function AdminAuditPage() {
  const { t } = useTranslation();
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [filterText, setFilterText] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<AuditLogItem[]>("/api/admin/audit-logs");
      setLogs(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : t("audit.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (log) =>
        log.action.toLowerCase().includes(q) ||
        (log.detail ?? "").toLowerCase().includes(q) ||
        (log.user_id ?? "").toLowerCase().includes(q)
    );
  }, [logs, filterText]);

  return (
    <AppShell title={t("routes.audit.title")}>
      <div className="space-y-5">
        <p className="text-sm text-(--ink-2)">{t("routes.audit.subtitle")}</p>

        <Input
          label={t("audit.filterLabel")}
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder={t("audit.filterPlaceholder")}
        />

        {loading && (
          <Card className="h-48 animate-pulse bg-(--tint)">
            <div className="h-full w-full" />
          </Card>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[color-mix(in_srgb,#B91C1C_14%,transparent)]">
            <p className="text-sm font-medium text-(--danger-text)">{error}</p>
            <Button variant="ghost" onClick={() => void loadLogs()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && filtered.length === 0 && (
          <EmptyState
            icon={<ShieldCheck className="h-5 w-5" />}
            title={t("audit.emptyTitle")}
            description={t("audit.emptyDescription")}
          />
        )}

        {!loading && !error && filtered.length > 0 && (
          <>
            {/* Mobile Stacked Cards (<768px) */}
            <div className="space-y-2.5 md:hidden">
              {filtered.map((log) => (
                <Card key={log.id} className="space-y-1.5 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="navy">{log.action}</Badge>
                    <span className="text-[11px] text-(--muted)">
                      {new Date(log.created_at).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs text-(--ink)">{log.detail ?? "—"}</p>
                  <p className="truncate text-[11px] text-(--muted)">
                    {t("audit.colUser")}: {log.user_id ?? "—"}
                  </p>
                </Card>
              ))}
            </div>

            {/* Desktop Table (>=768px) */}
            <Card className="hidden md:block overflow-x-auto p-0">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-(--line) bg-(--bg) text-xs font-semibold text-(--ink-2)">
                  <tr>
                    <th className="px-4 py-3">{t("audit.colTime")}</th>
                    <th className="px-4 py-3">{t("audit.colAction")}</th>
                    <th className="px-4 py-3">{t("audit.colUser")}</th>
                    <th className="px-4 py-3">{t("audit.colDetail")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--line)">
                  {filtered.map((log) => (
                    <tr key={log.id}>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-(--muted)">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <Badge tone="navy">{log.action}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-(--ink-2)">
                        {log.user_id ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-(--ink)">
                        {log.detail ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        )}
      </div>
    </AppShell>
  );
}
