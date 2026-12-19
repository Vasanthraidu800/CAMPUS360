import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Activity, ShieldCheck, Users } from "lucide-react";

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

  const uniqueActors = useMemo(
    () => new Set(logs.map((l) => l.user_id).filter(Boolean)).size,
    [logs]
  );
  const uniqueActions = useMemo(
    () => new Set(logs.map((l) => l.action)).size,
    [logs]
  );

  return (
    <AppShell title={t("routes.audit.title")}>
      <div className="space-y-6">
        <div className="hero-navy relative overflow-hidden rounded-2xl p-6 shadow-[0_12px_32px_rgba(11,31,58,0.16)]">
          <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#F5B700]">
            Admin Security &amp; Governance
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-white">
            {t("routes.audit.title")}
          </h2>
          <p className="mt-1 text-sm text-[#CBD5E1]">
            {t("routes.audit.subtitle")}
          </p>
        </div>

        {/* Real Summary KPI Row */}
        {!loading && !error && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="card-hover">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  Logged Events
                </span>
                <span className="icon-tile icon-tile-royal !h-9 !w-9">
                  <Activity className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2.5 text-3xl font-bold text-[#0B1F3A]">
                {logs.length}
              </p>
            </Card>

            <Card className="card-hover">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  Active Actors
                </span>
                <span className="icon-tile icon-tile-emerald !h-9 !w-9">
                  <Users className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2.5 text-3xl font-bold text-[#0B1F3A]">
                {uniqueActors}
              </p>
            </Card>

            <Card className="card-hover">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  Action Types
                </span>
                <span className="icon-tile icon-tile-gold !h-9 !w-9">
                  <ShieldCheck className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2.5 text-3xl font-bold text-[#0B1F3A]">
                {uniqueActions}
              </p>
            </Card>
          </div>
        )}

        <Card className="p-4">
          <Input
            label={t("audit.filterLabel")}
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={t("audit.filterPlaceholder")}
          />
        </Card>

        {loading && <div className="skeleton h-64 rounded-2xl" />}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#FECACA] bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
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
            {/* Mobile Stacked Cards */}
            <div className="space-y-2.5 md:hidden">
              {filtered.map((log) => (
                <Card key={log.id} className="space-y-1.5 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="navy">{log.action}</Badge>
                    <span className="text-[11px] text-[#64748B]">
                      {new Date(log.created_at).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-[#0B1F3A]">
                    {log.detail ?? "—"}
                  </p>
                  <p className="truncate font-mono text-[11px] text-[#64748B]">
                    {t("audit.colUser")}: {log.user_id ?? "—"}
                  </p>
                </Card>
              ))}
            </div>

            {/* Desktop Enterprise Table */}
            <Card className="hidden overflow-x-auto p-0 md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                  <tr>
                    <th className="px-5 py-3.5">{t("audit.colTime")}</th>
                    <th className="px-5 py-3.5">{t("audit.colAction")}</th>
                    <th className="px-5 py-3.5">{t("audit.colUser")}</th>
                    <th className="px-5 py-3.5">{t("audit.colDetail")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {filtered.map((log, i) => (
                    <tr
                      key={log.id}
                      className={`transition-colors hover:bg-[#EFF6FF]/40 ${
                        i % 2 === 1 ? "bg-[#F8FAFC]/50" : "bg-white"
                      }`}
                    >
                      <td className="whitespace-nowrap px-5 py-3.5 text-xs text-[#64748B]">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5">
                        <Badge tone="navy">{log.action}</Badge>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-[#475569]">
                        {log.user_id ?? "—"}
                      </td>
                      <td className="px-5 py-3.5 text-xs font-medium text-[#0B1F3A]">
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
