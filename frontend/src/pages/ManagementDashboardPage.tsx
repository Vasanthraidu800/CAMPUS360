import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Building2,
  FileText,
  Megaphone,
  Pencil,
  Trash2,
  Upload,
  Wrench,
} from "lucide-react";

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

interface MgmtStats { total_users: number; notices: number; services: number; offices: number; documents: number; events: number; holidays: number; students_below_75: number }
interface CampusEventItem { id: string; kind: string; title: string; event_date: string; venue: string }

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
  const [evDate, setEvDate] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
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
      const [svcList, docList, noticeList, officeList, statsData, eventList] = await Promise.all([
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
        kind: evKind, title: evTitle.trim(), description: "", event_date: evDate, venue: evVenue.trim(), target: "all",
      });
      setEvents((prev) => [...prev, created]); setEvTitle(""); setEvVenue("");
      showToast(t("final.success"), "success");
    } catch (err) { showToast(err instanceof ApiError ? err.detail : t("mgmtDash.loadError"), "error"); }
  };
  const handleSaveOffice = async (e: FormEvent) => {
    e.preventDefault();
    if (!officeId) return;
    try {
      const updated = await api.put<OfficeDetail>(`/api/offices/${officeId}`, {
        timings: officeTimings, contact_name: officeContact, contact_phone: officePhone, contact_email: officeEmail,
      });
      setOffices((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      showToast(t("final.success"), "success");
    } catch (err) { showToast(err instanceof ApiError ? err.detail : t("mgmtDash.loadError"), "error"); }
  };
  const selectOffice = (id: string) => {
    setOfficeId(id);
    const o = offices.find((x) => x.id === id);
    if (o) { setOfficeTimings(o.timings); setOfficeContact(o.contact_name); setOfficePhone(o.contact_phone); setOfficeEmail(o.contact_email); }
  };

  return (
    <AppShell title={t("routes.management.title")}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#334155]">
            {t("routes.management.subtitle")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/management/notices"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#132F56]"
            >
              <Megaphone className="h-3.5 w-3.5" />
              <span>{t("nav.manageNotices")}</span>
            </Link>
            <Link
              to="/management/import"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#F59E0B] bg-[#FEF3C7] px-3.5 py-2 text-xs font-semibold text-[#78350F] hover:bg-[#FDE68A]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{t("nav.importPdf")}</span>
            </Link>
            {user?.role === "admin" && (
              <Link
                to="/admin/audit"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F3A]/20 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-[#0B1F3A]/5"
              >
                <span>{t("nav.audit")}</span>
              </Link>
            )}
          </div>
        </div>

        {loading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <Card key={n} className="h-24 animate-pulse bg-[#0B1F3A]/5">
                <div className="h-full w-full" />
              </Card>
            ))}
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
            <Button variant="ghost" onClick={() => void loadConsole()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && (
          <>
            {/* Stat Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
                  <span>{t("mgmtDash.servicesCount")}</span>
                  <Wrench className="h-4 w-4 text-[#0B1F3A]" />
                </div>
                <p className="mt-2 text-2xl font-bold text-[#0B1F3A]">
                  {services.length}
                </p>
              </Card>
              <Card>
                <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
                  <span>{t("mgmtDash.documentsCount")}</span>
                  <FileText className="h-4 w-4 text-[#F59E0B]" />
                </div>
                <p className="mt-2 text-2xl font-bold text-[#0B1F3A]">
                  {documents.length}
                </p>
                <p className="text-xs text-[#166534]">
                  {t("mgmtDash.indexedCount", { indexed: indexedDocsCount })}
                </p>
              </Card>
              <Card>
                <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
                  <span>{t("mgmtDash.noticesCount")}</span>
                  <Megaphone className="h-4 w-4 text-[#0B1F3A]" />
                </div>
                <p className="mt-2 text-2xl font-bold text-[#0B1F3A]">
                  {notices.length}
                </p>
              </Card>
              <Card>
                <div className="flex items-center justify-between text-xs font-semibold text-[#475569]">
                  <span>{t("mgmtDash.officesCount")}</span>
                  <Building2 className="h-4 w-4 text-[#0B1F3A]" />
                </div>
                <p className="mt-2 text-2xl font-bold text-[#0B1F3A]">
                  {offices.length}
                </p>
              </Card>
            </div>

            {/* Recent Notices + Read Receipts */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#0B1F3A]">
                  {t("mgmtDash.recentNotices")}
                </h2>
                <Link
                  to="/management/notices"
                  className="text-xs font-semibold text-[#0B1F3A] underline"
                >
                  {t("studentDash.viewAll")}
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {notices.slice(0, 4).map((n) => {
                  const rec = receiptsMap[n.id];
                  return (
                    <div
                      key={n.id}
                      className="rounded-xl border border-[#0B1F3A]/10 bg-[#F8F7F4] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-[#0B1F3A]">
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
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0B1F3A]/10">
                            <div
                              className="h-full bg-[#16A34A]"
                              style={{ width: `${Math.min(100, rec.percent_read)}%` }}
                            />
                          </div>
                          <p className="text-xs text-[#475569]">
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

            {/* Live RAG Document Management */}
            <Card className="space-y-5">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[#0B1F3A]">
                <Upload className="h-4 w-4 text-[#F59E0B]" />
                <span>{t("mgmtDash.docsSection")}</span>
              </h2>

              <form
                onSubmit={handleUploadDoc}
                className="grid grid-cols-1 gap-3 rounded-xl border border-[#0B1F3A]/10 bg-[#F8F7F4] p-4 sm:grid-cols-2"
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
                    className="text-sm font-medium text-[#0B1F3A]"
                  >
                    {t("mgmtDash.docOffice")}
                  </label>
                  <select
                    id="doc-office"
                    value={docOfficeId}
                    onChange={(e) => setDocOfficeId(e.target.value)}
                    className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
                  >
                    <option value="">—</option>
                    {offices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2 flex flex-col gap-1.5">
                  <label
                    htmlFor="doc-file"
                    className="text-sm font-medium text-[#0B1F3A]"
                  >
                    {t("mgmtDash.docFile")}
                  </label>
                  <input
                    id="doc-file"
                    type="file"
                    accept=".pdf,.txt,.md"
                    required
                    onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                    className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2 text-xs text-[#0B1F3A]"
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
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0B1F3A]/10 bg-white px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#0B1F3A]">
                        {doc.title}
                      </p>
                      <p className="text-xs text-[#475569]">
                        {doc.category} · {doc.doc_date} · {doc.source}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={doc.indexed ? "success" : "amber"}>
                        {doc.indexed
                          ? t("mgmtDash.indexedBadge", {
                              chunks: doc.chunk_count,
                            })
                          : t("mgmtDash.unindexedBadge")}
                      </Badge>
                      {user?.role === "admin" && (
                        <Button
                          variant="danger"
                          className="px-2.5 py-1 text-xs"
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
              <h2 className="text-base font-semibold text-[#0B1F3A]">
                {t("mgmtDash.servicesSection")}
              </h2>

              <form
                onSubmit={handleSaveService}
                className="grid grid-cols-1 gap-3 rounded-xl border border-[#0B1F3A]/10 bg-[#F8F7F4] p-4 sm:grid-cols-2"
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
                    className="text-sm font-medium text-[#0B1F3A]"
                  >
                    {t("mgmtDash.serviceOffice")}
                  </label>
                  <select
                    id="svc-office"
                    value={svcOfficeId}
                    onChange={(e) => setSvcOfficeId(e.target.value)}
                    className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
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
                    className="text-sm font-medium text-[#0B1F3A]"
                  >
                    {t("mgmtDash.serviceDocs")}
                  </label>
                  <textarea
                    id="svc-docs"
                    rows={3}
                    value={svcDocsText}
                    onChange={(e) => setSvcDocsText(e.target.value)}
                    className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2 text-sm text-[#0B1F3A]"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="svc-steps"
                    className="text-sm font-medium text-[#0B1F3A]"
                  >
                    {t("mgmtDash.serviceSteps")}
                  </label>
                  <textarea
                    id="svc-steps"
                    rows={3}
                    value={svcStepsText}
                    onChange={(e) => setSvcStepsText(e.target.value)}
                    className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2 text-sm text-[#0B1F3A]"
                  />
                </div>

                <div className="sm:col-span-2 flex flex-wrap gap-2">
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

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {services.map((svc) => (
                  <div
                    key={svc.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#0B1F3A]/10 bg-white px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#0B1F3A]">
                        {svc.name}
                      </p>
                      <p className="text-xs text-[#475569]">
                        {svc.category} · {svc.fee}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      className="px-2.5 py-1 text-xs"
                      onClick={() => void startEditService(svc.id)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>{t("mgmtDash.editService")}</span>
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
            {stats && (
              <Card className="space-y-2">
                <h3 className="text-sm font-semibold text-[#0B1F3A]">{t("final.stats")}</h3>
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge tone="navy">Users: {stats.total_users}</Badge>
                  <Badge tone="navy">Notices: {stats.notices}</Badge>
                  <Badge tone="navy">Services: {stats.services}</Badge>
                  <Badge tone="navy">Offices: {stats.offices}</Badge>
                  <Badge tone="navy">Documents: {stats.documents}</Badge>
                  <Badge tone="amber">Below 75%: {stats.students_below_75}</Badge>
                </div>
              </Card>
            )}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card>
                <form onSubmit={handlePublishEvent} className="space-y-4">
                  <h3 className="text-sm font-semibold text-[#0B1F3A]">{t("final.eventsTitle")}</h3>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="ev-kind" className="text-sm font-medium text-[#0B1F3A]">{t("final.eventKind")}</label>
                    <select id="ev-kind" value={evKind} onChange={(e) => setEvKind(e.target.value)} className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2.5 text-sm">
                      <option value="event">{t("final.event")}</option>
                      <option value="holiday">{t("final.holiday")}</option>
                    </select>
                  </div>
                  <Input label={t("final.testTitle")} required value={evTitle} onChange={(e) => setEvTitle(e.target.value)} />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input label={t("final.testDate")} type="date" required value={evDate} onChange={(e) => setEvDate(e.target.value)} />
                    <Input label={t("final.venue")} value={evVenue} onChange={(e) => setEvVenue(e.target.value)} />
                  </div>
                  <Button type="submit">{t("final.publishEvent")}</Button>
                  <ul className="space-y-1 text-xs text-[#334155]">
                    {events.map((x) => <li key={x.id}>{x.event_date} · {x.kind} · {x.title} {x.venue ? `· ${x.venue}` : ""}</li>)}
                  </ul>
                </form>
              </Card>
              <Card>
                <form onSubmit={handleSaveOffice} className="space-y-4">
                  <h3 className="text-sm font-semibold text-[#0B1F3A]">{t("final.officeEdit")}</h3>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="office-select" className="text-sm font-medium text-[#0B1F3A]">{t("final.office")}</label>
                    <select id="office-select" value={officeId} onChange={(e) => selectOffice(e.target.value)} className="rounded-xl border border-[#0B1F3A]/20 bg-white px-3 py-2.5 text-sm">
                      {offices.map((o) => <option key={o.id} value={o.id}>{o.name} · {o.building} · {o.floor}</option>)}
                    </select>
                  </div>
                  <Input label={t("final.timings")} required value={officeTimings} onChange={(e) => setOfficeTimings(e.target.value)} />
                  <Input label={t("final.contactName")} required value={officeContact} onChange={(e) => setOfficeContact(e.target.value)} />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input label={t("final.contactPhone")} required value={officePhone} onChange={(e) => setOfficePhone(e.target.value)} />
                    <Input label={t("final.contactEmail")} required value={officeEmail} onChange={(e) => setOfficeEmail(e.target.value)} />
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
