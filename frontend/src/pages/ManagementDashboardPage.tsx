import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Building2,
  FileText,
  Megaphone,
  Pencil,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  Wrench,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AppShell } from "../components/layout/AppShell";
import { Badge, Button, Card, Input, Spinner, useToast } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../services/api";
import type { NoticeItem, NoticeReceipts } from "../types/academics";
import type { DocumentDetail, DocumentListItem } from "../types/assistant";
import type {
  OfficeDetail,
  ServiceDetail,
  ServiceListItem,
} from "../types/services";

interface MgmtStats {
  total_users: number;
  notices: number;
  services: number;
  offices: number;
  documents: number;
  events: number;
  holidays: number;
  students_below_75: number;
}
interface CampusEventItem {
  id: string;
  kind: string;
  title: string;
  event_date: string;
  venue: string;
}

export function ManagementDashboardPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { showToast } = useToast();

  const [services, setServices] = useState<ServiceListItem[]>([]);
  const [documents, setDocuments] = useState<DocumentListItem[]>([]);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [offices, setOffices] = useState<OfficeDetail[]>([]);
  const [receiptsMap, setReceiptsMap] = useState<Record<string, NoticeReceipts>>({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Document upload state
  const [docTitle, setDocTitle] = useState("");
  const [docCategory, setDocCategory] = useState("Academics");
  const [docDate, setDocDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [docOfficeId, setDocOfficeId] = useState("");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Service create/edit state
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [svcId, setSvcId] = useState("");
  const [svcName, setSvcName] = useState("");
  const [svcCategory, setSvcCategory] = useState("Certificates");
  const [svcFee, setSvcFee] = useState("Free");
  const [svcTime, setSvcTime] = useState("2 working days");
  const [svcOfficeId, setSvcOfficeId] = useState("");
  const [svcDesc, setSvcDesc] = useState("");
  const [svcDocsText, setSvcDocsText] = useState("");
  const [svcStepsText, setSvcStepsText] = useState("");
  const [savingSvc, setSavingSvc] = useState(false);

  const [stats, setStats] = useState<MgmtStats | null>(null);
  const [events, setEvents] = useState<CampusEventItem[]>([]);
  const [evKind, setEvKind] = useState("event");
  const [evTitle, setEvTitle] = useState("");
  const [evDate, setEvDate] = useState(() =>
    new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  );
  const [evVenue, setEvVenue] = useState("");
  const [officeId, setOfficeId] = useState("");
  const [officeTimings, setOfficeTimings] = useState("");
  const [officeContact, setOfficeContact] = useState("");
  const [officePhone, setOfficePhone] = useState("");
  const [officeEmail, setOfficeEmail] = useState("");

  const loadConsole = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [svcList, docList, noticeList, officeList, statsData, eventList] =
        await Promise.all([
          api.get<ServiceListItem[]>("/api/services"),
          api.get<DocumentListItem[]>("/api/documents"),
          api.get<NoticeItem[]>("/api/notices"),
          api.get<OfficeDetail[]>("/api/offices"),
          api.get<MgmtStats>("/api/management/stats"),
          api.get<CampusEventItem[]>("/api/events"),
        ]);
      setStats(statsData);
      setEvents(eventList);
      if (officeList.length > 0) {
        setOfficeId((prev) => prev || officeList[0].id);
        setOfficeTimings((prev) => prev || officeList[0].timings);
        setOfficeContact((prev) => prev || officeList[0].contact_name);
        setOfficePhone((prev) => prev || officeList[0].contact_phone);
        setOfficeEmail((prev) => prev || officeList[0].contact_email);
      }
      setServices(svcList);
      setDocuments(docList);
      setNotices(noticeList);
      setOffices(officeList);
      if (officeList.length > 0) {
        setSvcOfficeId((prev) => prev || officeList[0].id);
      }

      const recent = noticeList.slice(0, 4);
      const recEntries = await Promise.all(
        recent.map(async (n) => {
          try {
            const r = await api.get<NoticeReceipts>(`/api/notices/${n.id}/receipts`);
            return [n.id, r] as const;
          } catch {
            return null;
          }
        })
      );
      const rMap: Record<string, NoticeReceipts> = {};
      for (const entry of recEntries) {
        if (entry) rMap[entry[0]] = entry[1];
      }
      setReceiptsMap(rMap);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : t("mgmtDash.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadConsole();
  }, [loadConsole]);

  const overviewChartData = useMemo(
    () => [
      { label: "Services", count: services.length, color: "#1D4ED8" },
      { label: "Documents", count: documents.length, color: "#0B1F3A" },
      { label: "Notices", count: notices.length, color: "#F5B700" },
      { label: "Offices", count: offices.length, color: "#059669" },
      { label: "Events", count: events.length, color: "#EA580C" },
    ],
    [services.length, documents.length, notices.length, offices.length, events.length]
  );

  const handleUploadDoc = async (e: FormEvent) => {
    e.preventDefault();
    if (!docFile || uploading) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", docFile);
      fd.append("title", docTitle.trim());
      fd.append("category", docCategory.trim());
      fd.append("doc_date", docDate);
      if (docOfficeId) fd.append("office_id", docOfficeId);

      const created = await api.post<DocumentDetail>("/api/documents/upload", fd);
      setDocuments((prev) => [created, ...prev]);
      setDocTitle("");
      setDocFile(null);
      showToast(
        t("mgmtDash.uploadSuccess", {
          title: created.title,
          chunks: created.chunk_count,
        }),
        "success"
      );
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("mgmtDash.loadError"),
        "error"
      );
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteDoc = async (doc: DocumentListItem) => {
    if (!window.confirm(t("mgmtDash.confirmDeleteDoc", { title: doc.title }))) {
      return;
    }
    try {
      await api.delete(`/api/documents/${doc.id}`);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      showToast(t("mgmtDash.deleteSuccess"), "success");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("mgmtDash.loadError"),
        "error"
      );
    }
  };

  const startEditService = async (id: string) => {
    try {
      const detail = await api.get<ServiceDetail>(`/api/services/${id}`);
      setEditingServiceId(detail.id);
      setSvcId(detail.id);
      setSvcName(detail.name);
      setSvcCategory(detail.category);
      setSvcFee(detail.fee);
      setSvcTime(detail.processing_time);
      setSvcOfficeId(detail.office_id);
      setSvcDesc(detail.description);
      setSvcDocsText(detail.required_documents.join("\n"));
      setSvcStepsText(detail.procedure_steps.join("\n"));
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("mgmtDash.loadError"),
        "error"
      );
    }
  };

  const resetServiceForm = () => {
    setEditingServiceId(null);
    setSvcId("");
    setSvcName("");
    setSvcDesc("");
    setSvcDocsText("");
    setSvcStepsText("");
  };

  const handleSaveService = async (e: FormEvent) => {
    e.preventDefault();
    if (savingSvc) return;
    setSavingSvc(true);
    const required_documents = svcDocsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const procedure_steps = svcStepsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      if (editingServiceId) {
        const updated = await api.put<ServiceDetail>(
          `/api/services/${editingServiceId}`,
          {
            name: svcName.trim(),
            description: svcDesc.trim(),
            category: svcCategory.trim(),
            fee: svcFee.trim(),
            processing_time: svcTime.trim(),
            office_id: svcOfficeId,
            required_documents,
            procedure_steps,
          }
        );
        setServices((prev) =>
          prev.map((s) => (s.id === updated.id ? updated : s))
        );
      } else {
        const created = await api.post<ServiceDetail>("/api/services", {
          id: svcId.trim(),
          name: svcName.trim(),
          description: svcDesc.trim(),
          category: svcCategory.trim(),
          fee: svcFee.trim(),
          processing_time: svcTime.trim(),
          office_id: svcOfficeId,
          required_documents,
          procedure_steps,
        });
        setServices((prev) => [created, ...prev]);
      }
      resetServiceForm();
      showToast(t("mgmtDash.serviceSaved"), "success");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("mgmtDash.loadError"),
        "error"
      );
    } finally {
      setSavingSvc(false);
    }
  };

  const indexedDocsCount = documents.filter((d) => d.indexed).length;

  const handlePublishEvent = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.post<CampusEventItem>("/api/events", {
        kind: evKind,
        title: evTitle.trim(),
        description: "",
        event_date: evDate,
        venue: evVenue.trim(),
        target: "all",
      });
      setEvents((prev) => [...prev, created]);
      setEvTitle("");
      setEvVenue("");
      showToast(t("final.success"), "success");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("mgmtDash.loadError"),
        "error"
      );
    }
  };

  const handleSaveOffice = async (e: FormEvent) => {
    e.preventDefault();
    if (!officeId) return;
    try {
      const updated = await api.put<OfficeDetail>(`/api/offices/${officeId}`, {
        timings: officeTimings,
        contact_name: officeContact,
        contact_phone: officePhone,
        contact_email: officeEmail,
      });
      setOffices((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      showToast(t("final.success"), "success");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("mgmtDash.loadError"),
        "error"
      );
    }
  };

  const selectOffice = (id: string) => {
    setOfficeId(id);
    const o = offices.find((x) => x.id === id);
    if (o) {
      setOfficeTimings(o.timings);
      setOfficeContact(o.contact_name);
      setOfficePhone(o.contact_phone);
      setOfficeEmail(o.contact_email);
    }
  };

  return (
    <AppShell title={t("routes.management.title")}>
      <div className="space-y-6">
        {/* Deep Navy Institutional Console Hero */}
        <div className="hero-management relative overflow-hidden rounded-2xl p-6 shadow-[0_12px_32px_rgba(11,31,58,0.16)] sm:p-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[#F5B700]/15 blur-2xl"
          />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#F5B700]">
                {user?.role === "admin" ? "Administration Portal" : "Management Console"}
              </p>
              <h2 className="text-2xl font-bold tracking-tight text-white">
                {t("routes.management.title")}
              </h2>
              <p className="text-sm text-[#CBD5E1]">
                {t("routes.management.subtitle")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                to="/management/notices"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] px-4 py-2 text-xs font-bold text-[#0B1F3A] shadow-sm hover:bg-[#E0A800] transition-colors"
              >
                <Megaphone className="h-3.5 w-3.5" />
                <span>{t("nav.manageNotices")}</span>
              </Link>
              {user?.role === "admin" && (
                <Link
                  to="/admin/audit"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white backdrop-blur-sm hover:bg-white/20 transition-colors"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{t("nav.audit")}</span>
                </Link>
              )}
            </div>
          </div>
        </div>

        {loading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="skeleton h-28 rounded-2xl" />
            ))}
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#FECACA] bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
            <Button variant="ghost" onClick={() => void loadConsole()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && (
          <>
            {/* KPI Stat Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="card-hover">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  <span>{stats ? "Total Users" : t("mgmtDash.servicesCount")}</span>
                  <span className="icon-tile icon-tile-royal !h-9 !w-9">
                    <Users className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2.5 text-3xl font-bold text-[#0B1F3A]">
                  {stats ? stats.total_users : services.length}
                </p>
                {stats && (
                  <p className="mt-1 text-xs text-[#EA580C] font-medium">
                    {stats.students_below_75} student(s) below 75% attendance
                  </p>
                )}
              </Card>

              <Card className="card-hover">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  <span>{t("mgmtDash.documentsCount")}</span>
                  <span className="icon-tile icon-tile-navy !h-9 !w-9">
                    <FileText className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2.5 text-3xl font-bold text-[#0B1F3A]">
                  {documents.length}
                </p>
                <p className="mt-1 text-xs font-medium text-[#059669]">
                  {t("mgmtDash.indexedCount", { indexed: indexedDocsCount })}
                </p>
              </Card>

              <Card className="card-hover">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  <span>{t("mgmtDash.noticesCount")}</span>
                  <span className="icon-tile icon-tile-gold !h-9 !w-9">
                    <Megaphone className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2.5 text-3xl font-bold text-[#0B1F3A]">
                  {notices.length}
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  {services.length} campus services active
                </p>
              </Card>

              <Card className="card-hover">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  <span>{t("mgmtDash.officesCount")}</span>
                  <span className="icon-tile icon-tile-emerald !h-9 !w-9">
                    <Building2 className="h-4 w-4" />
                  </span>
                </div>
                <p className="mt-2.5 text-3xl font-bold text-[#0B1F3A]">
                  {offices.length}
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  {events.length} scheduled events &amp; holidays
                </p>
              </Card>
            </div>

            {/* Institutional Activity Chart + Read Receipts */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <Card className="space-y-3 lg:col-span-6">
                <div>
                  <h2 className="text-base font-bold text-[#0B1F3A]">
                    Campus Resources Overview
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    Live counts from connected Campus360 endpoints
                  </p>
                </div>
                <div className="h-[240px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={overviewChartData}
                      margin={{ top: 12, right: 12, left: -18, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#E2E8F0"
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: "#334155", fontSize: 12, fontWeight: 600 }}
                        axisLine={{ stroke: "#CBD5E1" }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: "#64748B", fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: "#F1F5F9" }}
                        contentStyle={{
                          borderRadius: "12px",
                          border: "1px solid #E2E8F0",
                          fontSize: "12px",
                        }}
                      />
                      <Bar dataKey="count" radius={[8, 8, 0, 0]} maxBarSize={48}>
                        {overviewChartData.map((d) => (
                          <Cell key={d.label} fill={d.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>

              <Card className="space-y-3 lg:col-span-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#0B1F3A]">
                    {t("mgmtDash.recentNotices")}
                  </h2>
                  <Link
                    to="/management/notices"
                    className="text-xs font-semibold text-[#1D4ED8] hover:underline"
                  >
                    {t("studentDash.viewAll")}
                  </Link>
                </div>
                <div className="space-y-2.5">
                  {notices.slice(0, 4).map((n) => {
                    const rec = receiptsMap[n.id];
                    return (
                      <div
                        key={n.id}
                        className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-bold text-[#0B1F3A]">
                            {n.title}
                          </p>
                          {n.priority === "emergency" && (
                            <Badge tone="danger">
                              {t("notices.emergencyBadge")}
                            </Badge>
                          )}
                        </div>
                        {rec && (
                          <div className="space-y-1">
                            <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                              <div
                                className="h-full rounded-full bg-[#059669] transition-all duration-300"
                                style={{
                                  width: `${Math.min(100, rec.percent_read)}%`,
                                }}
                              />
                            </div>
                            <p className="text-xs text-[#64748B]">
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
            </div>

            {/* Live RAG Document Management */}
            <Card className="space-y-5">
              <div className="flex items-center gap-2.5">
                <span className="icon-tile icon-tile-royal !h-9 !w-9">
                  <Upload className="h-4 w-4" />
                </span>
                <h2 className="text-base font-bold text-[#0B1F3A]">
                  {t("mgmtDash.docsSection")}
                </h2>
              </div>

              <form
                onSubmit={handleUploadDoc}
                className="grid grid-cols-1 gap-3.5 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:grid-cols-2"
              >
                <Input
                  label={t("mgmtDash.docTitle")}
                  required
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                />
                <Input
                  label={t("mgmtDash.docCategory")}
                  required
                  value={docCategory}
                  onChange={(e) => setDocCategory(e.target.value)}
                />
                <Input
                  label={t("mgmtDash.docDate")}
                  type="date"
                  required
                  value={docDate}
                  onChange={(e) => setDocDate(e.target.value)}
                />
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="doc-office"
                    className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                  >
                    {t("mgmtDash.docOffice")}
                  </label>
                  <select
                    id="doc-office"
                    value={docOfficeId}
                    onChange={(e) => setDocOfficeId(e.target.value)}
                    className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
                  >
                    <option value="">—</option>
                    {offices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <label
                    htmlFor="doc-file"
                    className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                  >
                    {t("mgmtDash.docFile")}
                  </label>
                  <input
                    id="doc-file"
                    type="file"
                    accept=".pdf,.txt,.md"
                    required
                    onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                    className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-3.5 py-3 text-xs text-[#0B1F3A]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <Button type="submit" disabled={uploading || !docFile}>
                    {uploading ? (
                      <>
                        <Spinner size="sm" />
                        <span>{t("mgmtDash.uploadingDoc")}</span>
                      </>
                    ) : (
                      <>
                        <Upload className="h-4 w-4" />
                        <span>{t("mgmtDash.uploadDoc")}</span>
                      </>
                    )}
                  </Button>
                </div>
              </form>

              <div className="space-y-2">
                {documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 transition-colors hover:bg-[#F8FAFC]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#0B1F3A]">
                        {doc.title}
                      </p>
                      <p className="text-xs text-[#64748B]">
                        {doc.category} · {doc.doc_date} · {doc.source}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={doc.indexed ? "success" : "orange"}>
                        {doc.indexed
                          ? t("mgmtDash.indexedBadge", {
                              chunks: doc.chunk_count,
                            })
                          : t("mgmtDash.unindexedBadge")}
                      </Badge>
                      {user?.role === "admin" && (
                        <Button
                          variant="danger"
                          className="px-2.5 py-1.5 text-xs"
                          aria-label={`${t("mgmtDash.deleteDoc")} ${doc.title}`}
                          onClick={() => void handleDeleteDoc(doc)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            {/* Service Directory Management */}
            <Card className="space-y-5">
              <div className="flex items-center gap-2.5">
                <span className="icon-tile icon-tile-navy !h-9 !w-9">
                  <Wrench className="h-4 w-4" />
                </span>
                <h2 className="text-base font-bold text-[#0B1F3A]">
                  {t("mgmtDash.servicesSection")}
                </h2>
              </div>

              <form
                onSubmit={handleSaveService}
                className="grid grid-cols-1 gap-3.5 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:grid-cols-2"
              >
                <Input
                  label={t("mgmtDash.serviceId")}
                  required
                  disabled={Boolean(editingServiceId)}
                  value={svcId}
                  onChange={(e) => setSvcId(e.target.value)}
                />
                <Input
                  label={t("mgmtDash.serviceName")}
                  required
                  value={svcName}
                  onChange={(e) => setSvcName(e.target.value)}
                />
                <Input
                  label={t("mgmtDash.serviceCategory")}
                  required
                  value={svcCategory}
                  onChange={(e) => setSvcCategory(e.target.value)}
                />
                <Input
                  label={t("mgmtDash.serviceFee")}
                  required
                  value={svcFee}
                  onChange={(e) => setSvcFee(e.target.value)}
                />
                <Input
                  label={t("mgmtDash.serviceTime")}
                  required
                  value={svcTime}
                  onChange={(e) => setSvcTime(e.target.value)}
                />
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="svc-office"
                    className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                  >
                    {t("mgmtDash.serviceOffice")}
                  </label>
                  <select
                    id="svc-office"
                    value={svcOfficeId}
                    onChange={(e) => setSvcOfficeId(e.target.value)}
                    className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
                  >
                    {offices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <Input
                    label={t("mgmtDash.serviceDesc")}
                    required
                    value={svcDesc}
                    onChange={(e) => setSvcDesc(e.target.value)}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="svc-docs"
                    className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                  >
                    {t("mgmtDash.serviceDocs")}
                  </label>
                  <textarea
                    id="svc-docs"
                    rows={3}
                    value={svcDocsText}
                    onChange={(e) => setSvcDocsText(e.target.value)}
                    className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0B1F3A]"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="svc-steps"
                    className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                  >
                    {t("mgmtDash.serviceSteps")}
                  </label>
                  <textarea
                    id="svc-steps"
                    rows={3}
                    value={svcStepsText}
                    onChange={(e) => setSvcStepsText(e.target.value)}
                    className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0B1F3A]"
                  />
                </div>

                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  <Button type="submit" disabled={savingSvc}>
                    {editingServiceId
                      ? t("mgmtDash.updateService")
                      : t("mgmtDash.createService")}
                  </Button>
                  {editingServiceId && (
                    <Button variant="ghost" onClick={resetServiceForm}>
                      {t("mgmtDash.cancelEdit")}
                    </Button>
                  )}
                </div>
              </form>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {services.map((svc) => (
                  <div
                    key={svc.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 transition-colors hover:bg-[#F8FAFC]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#0B1F3A]">
                        {svc.name}
                      </p>
                      <p className="text-xs text-[#64748B]">
                        {svc.category} · {svc.fee}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      className="px-2.5 py-1.5 text-xs"
                      onClick={() => void startEditService(svc.id)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>{t("mgmtDash.editService")}</span>
                    </Button>
                  </div>
                ))}
              </div>
            </Card>

            {/* Events & Office Editor */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Card>
                <form onSubmit={handlePublishEvent} className="space-y-4">
                  <h3 className="text-base font-bold text-[#0B1F3A]">
                    {t("final.eventsTitle")}
                  </h3>
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="ev-kind"
                      className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                    >
                      {t("final.eventKind")}
                    </label>
                    <select
                      id="ev-kind"
                      value={evKind}
                      onChange={(e) => setEvKind(e.target.value)}
                      className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
                    >
                      <option value="event">{t("final.event")}</option>
                      <option value="holiday">{t("final.holiday")}</option>
                    </select>
                  </div>
                  <Input
                    label={t("final.testTitle")}
                    required
                    value={evTitle}
                    onChange={(e) => setEvTitle(e.target.value)}
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input
                      label={t("final.testDate")}
                      type="date"
                      required
                      value={evDate}
                      onChange={(e) => setEvDate(e.target.value)}
                    />
                    <Input
                      label={t("final.venue")}
                      value={evVenue}
                      onChange={(e) => setEvVenue(e.target.value)}
                    />
                  </div>
                  <Button type="submit">{t("final.publishEvent")}</Button>
                  <ul className="space-y-1.5 pt-2 text-xs text-[#475569]">
                    {events.map((x) => (
                      <li
                        key={x.id}
                        className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"
                      >
                        <strong className="text-[#0B1F3A]">{x.event_date}</strong> ·{" "}
                        {x.kind} · {x.title}
                        {x.venue ? ` · ${x.venue}` : ""}
                      </li>
                    ))}
                  </ul>
                </form>
              </Card>

              <Card>
                <form onSubmit={handleSaveOffice} className="space-y-4">
                  <h3 className="text-base font-bold text-[#0B1F3A]">
                    {t("final.officeEdit")}
                  </h3>
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="office-select"
                      className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                    >
                      {t("final.office")}
                    </label>
                    <select
                      id="office-select"
                      value={officeId}
                      onChange={(e) => selectOffice(e.target.value)}
                      className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
                    >
                      {offices.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} · {o.building} · {o.floor}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Input
                    label={t("final.timings")}
                    required
                    value={officeTimings}
                    onChange={(e) => setOfficeTimings(e.target.value)}
                  />
                  <Input
                    label={t("final.contactName")}
                    required
                    value={officeContact}
                    onChange={(e) => setOfficeContact(e.target.value)}
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input
                      label={t("final.contactPhone")}
                      required
                      value={officePhone}
                      onChange={(e) => setOfficePhone(e.target.value)}
                    />
                    <Input
                      label={t("final.contactEmail")}
                      required
                      value={officeEmail}
                      onChange={(e) => setOfficeEmail(e.target.value)}
                    />
                  </div>
                  <Button type="submit">{t("final.saveOffice")}</Button>
                </form>
              </Card>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
