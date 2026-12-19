import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Eye,
  MessageSquarePlus,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
  XCircle,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { CertificateFilePreview } from "../components/certificates/CertificateFilePreview";
import {
  CLASSIFICATION_META,
  DEMO_SIMULATED_BANNER,
  FACULTY_STATUS_META,
  riskSeverityTone,
  shortenUrl,
} from "../components/certificates/classificationUi";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Spinner,
  useToast,
} from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../services/api";
import type {
  BatchJob,
  CertificateDetail,
  FacultyCertificateStats,
  StudentCertificate,
} from "../types/certificates";
import { formatDateTime } from "../utils/date";

type FilterKey =
  | "all"
  | "PENDING"
  | "VERIFIED"
  | "SUSPECTED_FRAUD"
  | "MANUAL_REVIEW"
  | "approved"
  | "rejected"
  | "info_requested";

const FILTER_TABS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "VERIFIED", label: "Officially Verified" },
  { key: "SUSPECTED_FRAUD", label: "Suspected Fraud" },
  { key: "MANUAL_REVIEW", label: "Manual Review" },
  { key: "PENDING", label: "Pending" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "info_requested", label: "Additional Docs" },
];

export function FacultyCertificatesPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { showToast } = useToast();

  const [stats, setStats] = useState<FacultyCertificateStats | null>(null);
  const [items, setItems] = useState<StudentCertificate[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterKey, setFilterKey] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Batch job polling
  const [activeJob, setActiveJob] = useState<BatchJob | null>(null);
  const [batchStarting, setBatchStarting] = useState(false);
  const pollRef = useRef<number | null>(null);

  // Detail modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<CertificateDetail | null>(null);
  const [decisionComment, setDecisionComment] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (["approved", "rejected", "info_requested"].includes(filterKey)) {
        params.set("faculty_status", filterKey);
      } else if (filterKey !== "all") {
        params.set("classification", filterKey);
      }
      if (search.trim()) params.set("search", search.trim());

      const qs = params.toString() ? `?${params.toString()}` : "";
      const [statsRes, listRes] = await Promise.all([
        api.get<FacultyCertificateStats>("/api/faculty/certificates/statistics"),
        api.get<StudentCertificate[]>(`/api/faculty/certificates${qs}`),
      ]);
      setStats(statsRes);
      setItems(listRes);
    } catch (err) {
      showToast(err instanceof ApiError ? err.detail : t("certificates.loadError"), "error");
    } finally {
      setLoading(false);
    }
  }, [filterKey, search, showToast, t]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadDashboard(), 180);
    return () => window.clearTimeout(timer);
  }, [loadDashboard]);

  const startBatchPolling = useCallback(
    (jobId: string) => {
      stopPolling();
      pollRef.current = window.setInterval(async () => {
        try {
          const job = await api.get<BatchJob>(`/api/faculty/certificates/batch-jobs/${jobId}`);
          setActiveJob(job);
          if (job.status === "completed" || job.status === "partial_failure" || job.status === "failed") {
            stopPolling();
            showToast(
              `Batch finished: ${job.success_count} processed, ${job.failure_count} failed.`,
              job.failure_count > 0 ? "info" : "success"
            );
            setSelectedIds(new Set());
            void loadDashboard();
          }
        } catch {
          stopPolling();
        }
      }, 600);
    },
    [stopPolling, showToast, loadDashboard]
  );

  const handleBatchVerify = async (idsToRun?: string[]) => {
    const targetIds = idsToRun ?? Array.from(selectedIds);
    if (targetIds.length === 0 || batchStarting) return;
    setBatchStarting(true);
    try {
      const job = await api.post<BatchJob>("/api/faculty/certificates/batch-verify", {
        certificate_ids: targetIds,
      });
      setActiveJob(job);
      startBatchPolling(job.id);
    } catch (err) {
      showToast(err instanceof ApiError ? err.detail : "Could not start batch verification.", "error");
    } finally {
      setBatchStarting(false);
    }
  };

  const handleRetryFailed = () => {
    if (!activeJob) return;
    const failedIds = activeJob.results_json
      .filter((r) => r.status === "failed")
      .map((r) => r.certificate_id);
    if (failedIds.length > 0) void handleBatchVerify(failedIds);
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === items.length && items.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((c) => c.id)));
    }
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openDetail = async (certId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDecisionComment("");
    setDetail(null);
    try {
      const res = await api.get<CertificateDetail>(`/api/faculty/certificates/${certId}/verification`);
      setDetail(res);
    } catch (err) {
      showToast(err instanceof ApiError ? err.detail : "Could not load certificate verification.", "error");
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSingleVerify = async () => {
    if (!detail || actionBusy) return;
    setActionBusy(true);
    try {
      const updated = await api.post<CertificateDetail>(
        `/api/faculty/certificates/${detail.id}/verify`
      );
      setDetail(updated);
      showToast(
        `QR verification completed: ${updated.ai_classification ?? "updated"}.`,
        "success"
      );
      void loadDashboard();
    } catch (err) {
      showToast(err instanceof ApiError ? err.detail : "Verification failed.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleDecision = async (
    action: "approve" | "reject" | "request-information" | "manual-review"
  ) => {
    if (!detail || actionBusy) return;
    if ((action === "reject" || action === "request-information") && decisionComment.trim().length < 5) {
      showToast("Please enter a reason/comment (at least 5 characters).", "error");
      return;
    }
    setActionBusy(true);
    try {
      const updated = await api.post<CertificateDetail>(
        `/api/faculty/certificates/${detail.id}/${action}`,
        { comment: decisionComment.trim() }
      );
      setDetail(updated);
      setDecisionComment("");
      showToast(`Decision saved: ${action.replaceAll("-", " ")}.`, "success");
      void loadDashboard();
    } catch (err) {
      showToast(err instanceof ApiError ? err.detail : "Could not save decision.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleResetDemo = async () => {
    try {
      const res = await api.post<{ removed: number; reseeded: number }>(
        "/api/admin/certificates/reset-demo"
      );
      showToast(`Demo reset complete (${res.reseeded} QR-embedded demo certificates seeded).`, "success");
      await loadDashboard();
    } catch (err) {
      showToast(err instanceof ApiError ? err.detail : "Reset failed.", "error");
    }
  };

  const allSelected = items.length > 0 && selectedIds.size === items.length;
  const ver = detail?.latest_verification ?? null;

  return (
    <AppShell title={t("nav.certificateVerification")}>
      <div className="space-y-6">
        {/* Hero */}
        <section className="hero-faculty rounded-3xl p-6 text-white shadow-[0_12px_36px_rgba(11,31,58,0.16)] sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              {stats?.is_demo_mode && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F5B700]/45 bg-[#F5B700]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-[#FDE68A]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {DEMO_SIMULATED_BANNER}
                </span>
              )}
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                AI Certificate Verification
              </h2>
              <p className="max-w-2xl text-sm text-[#D1FAE5]">
                Scan embedded QR codes, compare certificate details against official issuer records field by field, and make final institutional decisions.
              </p>
            </div>

            {user?.role === "admin" && (
              <Button
                variant="ghost"
                className="border-white/25 bg-white/10 text-xs text-white hover:bg-white/20"
                onClick={() => void handleResetDemo()}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset QR Demo Data</span>
              </Button>
            )}
          </div>
        </section>

        {/* Dashboard KPIs (Required 5 + Approved/Rejected) */}
        {stats && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[
              { label: "Total Submitted", value: stats.total_submitted, tone: "text-[#0B1F3A]" },
              { label: "Officially Verified", value: stats.officially_verified || stats.verified, tone: "text-[#059669]" },
              { label: "Suspected Fraud", value: stats.suspected_fraud, tone: "text-[#DC2626]" },
              { label: "Manual Review Required", value: stats.manual_review_required, tone: "text-[#92400E]" },
              { label: "Pending Verification", value: stats.pending_verification, tone: "text-[#475569]" },
              { label: "Approved", value: stats.approved, tone: "text-[#065F46]" },
              { label: "Rejected", value: stats.rejected, tone: "text-[#991B1B]" },
            ].map((k) => (
              <Card key={k.label} className="p-4">
                <p className="text-[10px] font-bold uppercase tracking-[0.04em] text-[#64748B]">
                  {k.label}
                </p>
                <p className={`mt-1.5 text-2xl font-extrabold tabular ${k.tone}`}>{k.value}</p>
              </Card>
            ))}
          </div>
        )}

        {/* Batch Job Live Progress Card */}
        {activeJob && (
          <Card className="space-y-3 border-[#BFDBFE] bg-[#EFF6FF]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-[#0B1F3A]">
                  Batch QR Verification — {activeJob.status.replaceAll("_", " ").toUpperCase()}
                </p>
                <p className="text-xs text-[#475569]">
                  Processed {activeJob.processed_count}/{activeJob.total_count} ·{" "}
                  <span className="font-semibold text-[#065F46]">{activeJob.success_count} succeeded</span> ·{" "}
                  <span className="font-semibold text-[#991B1B]">{activeJob.failure_count} failed</span>{" "}
                  (Faculty retains final approval/rejection authority.)
                </p>
              </div>
              <div className="flex items-center gap-2">
                {activeJob.failure_count > 0 && activeJob.status !== "running" && (
                  <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={handleRetryFailed}>
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Retry Failed</span>
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveJob(null)}
                  className="cursor-pointer text-xs font-semibold text-[#475569] hover:text-[#0B1F3A]"
                >
                  Dismiss
                </button>
              </div>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white">
              <div
                className="h-full bg-[#1D4ED8] transition-all"
                style={{
                  width: `${
                    activeJob.total_count > 0
                      ? Math.round((activeJob.processed_count / activeJob.total_count) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
          </Card>
        )}

        {/* Filter, Search & Bulk Actions Toolbar */}
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative max-w-md min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student name, roll ID, certificate ID, or issuer..."
                className="w-full rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] py-2 pr-3 pl-9 text-xs text-[#0B1F3A] focus-visible:border-[#1D4ED8] focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/20 focus-visible:outline-none"
              />
            </div>

            <Button
              disabled={selectedIds.size === 0 || batchStarting}
              onClick={() => void handleBatchVerify()}
              className="px-4 py-2 text-xs"
            >
              {batchStarting ? <Spinner size="sm" /> : <Play className="h-3.5 w-3.5" />}
              <span>Run QR Verification ({selectedIds.size})</span>
            </Button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="tablist">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={filterKey === tab.key}
                onClick={() => setFilterKey(tab.key)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  filterKey === tab.key
                    ? "bg-[#0B1F3A] text-white"
                    : "bg-[#F1F5F9] text-[#475569] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </Card>

        {/* Certificate Review Table (Desktop) + Cards (Mobile) */}
        {loading ? (
          <div className="flex justify-center py-12">
            <Spinner size="md" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<ClipboardCheck className="h-6 w-6" />}
            title="No matching certificates"
            description="Adjust filters or search criteria to view submitted student certificates."
          />
        ) : (
          <>
            <Card className="hidden overflow-x-auto p-0 md:block">
              <table className="w-full min-w-[1000px] border-collapse text-left text-xs">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-[0.05em] text-[#64748B]">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label="Select all certificates"
                        checked={allSelected}
                        onChange={toggleSelectAll}
                        className="h-4 w-4 accent-[#1D4ED8]"
                      />
                    </th>
                    <th className="px-3 py-3">Student</th>
                    <th className="px-3 py-3">Certificate &amp; Issuer</th>
                    <th className="px-3 py-3">QR Verification URL</th>
                    <th className="px-3 py-3">Verification Status</th>
                    <th className="px-3 py-3">Mismatch Details</th>
                    <th className="px-3 py-3">Submitted</th>
                    <th className="px-3 py-3">Faculty Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {items.map((cert) => {
                    const cls = cert.ai_classification
                      ? CLASSIFICATION_META[cert.ai_classification]
                      : CLASSIFICATION_META.PENDING;
                    const fac = FACULTY_STATUS_META[cert.faculty_status];
                    return (
                      <tr key={cert.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            aria-label={`Select ${cert.title}`}
                            checked={selectedIds.has(cert.id)}
                            onChange={() => toggleRow(cert.id)}
                            className="h-4 w-4 accent-[#1D4ED8]"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <p className="font-semibold text-[#0B1F3A]">{cert.student_name}</p>
                          <p className="font-mono text-[10px] text-[#64748B]">
                            {cert.student_roll_number || "—"}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <p className="font-semibold text-[#0B1F3A]">{cert.title}</p>
                          <p className="text-[11px] text-[#64748B]">
                            {cert.issuing_organization || "Unknown issuer"}
                            {cert.certificate_number ? ` · ${cert.certificate_number}` : ""}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          {cert.qr_verification_url ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#1D4ED8]">
                              <QrCode className="h-3 w-3 shrink-0" />
                              {shortenUrl(cert.qr_verification_url, 28)}
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#94A3B8]">No QR detected</span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <Badge tone={cls.tone}>{cls.label}</Badge>
                        </td>
                        <td className="max-w-[180px] px-3 py-3">
                          {cert.mismatch_count > 0 ? (
                            <span className="text-[11px] font-medium text-[#DC2626]">
                              {cert.mismatch_count} mismatch{cert.mismatch_count > 1 ? "es" : ""}
                            </span>
                          ) : cert.ai_classification === "VERIFIED" ? (
                            <span className="text-[11px] font-medium text-[#059669]">All match</span>
                          ) : (
                            <span className="text-[11px] text-[#94A3B8]">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-[#64748B]">
                          {formatDateTime(cert.created_at)}
                        </td>
                        <td className="px-3 py-3">
                          <Badge tone={fac.tone}>{fac.label}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="ghost"
                            className="px-2.5 py-1 text-xs"
                            onClick={() => void openDetail(cert.id)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Review</span>
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>

            <div className="space-y-3 md:hidden">
              {items.map((cert) => {
                const cls = cert.ai_classification
                  ? CLASSIFICATION_META[cert.ai_classification]
                  : CLASSIFICATION_META.PENDING;
                const fac = FACULTY_STATUS_META[cert.faculty_status];
                return (
                  <Card key={cert.id} className="space-y-2.5 p-4">
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(cert.id)}
                        onChange={() => toggleRow(cert.id)}
                        className="mt-1 h-4 w-4 accent-[#1D4ED8]"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-[#0B1F3A]">{cert.title}</p>
                        <p className="text-xs text-[#64748B]">
                          {cert.student_name} · {cert.student_roll_number || "—"}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone={cls.tone}>{cls.label}</Badge>
                      <Badge tone={fac.tone}>{fac.label}</Badge>
                      {cert.qr_verification_url && <Badge tone="info">QR</Badge>}
                    </div>
                    <Button
                      variant="ghost"
                      className="w-full py-1.5 text-xs"
                      onClick={() => void openDetail(cert.id)}
                    >
                      Review Certificate
                    </Button>
                  </Card>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Detailed QR Certificate Review Modal */}
      {detailOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
        >
          <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-[#E2E8F0] bg-white shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B1F3A] px-6 py-4 text-white">
              <div className="min-w-0">
                <h3 className="truncate text-base font-bold">
                  {detail?.title || "Certificate Verification Review"}
                </h3>
                <p className="text-xs text-[#CBD5E1]">
                  {detail ? `${detail.student_name} (${detail.student_roll_number || "No Roll ID"})` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {detail && (
                  <Button
                    variant="gold"
                    disabled={actionBusy}
                    className="px-3 py-1.5 text-xs"
                    onClick={() => void handleSingleVerify()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{ver ? "Re-scan & Verify" : "Run QR Verify"}</span>
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailOpen(false)}
                  aria-label="Close"
                  className="cursor-pointer rounded-xl p-1.5 text-[#CBD5E1] hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto p-5 sm:p-6">
              {detailLoading || !detail ? (
                <div className="flex justify-center py-14">
                  <Spinner size="md" />
                </div>
              ) : (
                <div className="space-y-5">
                  {detail.is_simulated && (
                    <div className="flex items-center gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-2.5 text-xs font-bold text-[#92400E]">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        {DEMO_SIMULATED_BANNER}: External issuer responses below are synthetic demonstration data.
                      </span>
                    </div>
                  )}

                  {/* Official 4-Outcome Status Banner */}
                  {(() => {
                    const cls = detail.ai_classification ?? "PENDING";
                    const meta = CLASSIFICATION_META[cls] ?? CLASSIFICATION_META.MANUAL_REVIEW;
                    return (
                      <div className={`rounded-2xl border px-4 py-3 text-xs font-bold ${meta.bannerClass}`}>
                        {ver?.status_banner || detail.status_banner || meta.defaultBanner}
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    {/* Left: Preview + Faculty Decision Controls */}
                    <div className="space-y-5 lg:col-span-5">
                      <CertificateFilePreview
                        certificateId={detail.id}
                        filename={detail.original_filename}
                        contentType={detail.content_type}
                      />

                      <Card className="space-y-3 border-[#CBD5E1] bg-[#F8FAFC]">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-sm font-bold text-[#0B1F3A]">Faculty Decision</h4>
                          <Badge tone={FACULTY_STATUS_META[detail.faculty_status].tone}>
                            {FACULTY_STATUS_META[detail.faculty_status].label}
                          </Badge>
                        </div>

                        <textarea
                          rows={3}
                          value={decisionComment}
                          onChange={(e) => setDecisionComment(e.target.value)}
                          placeholder="Add reason/comment (mandatory for Reject or Request Additional Docs)..."
                          className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0B1F3A] focus-visible:border-[#1D4ED8] focus-visible:outline-none"
                        />

                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            disabled={actionBusy}
                            className="border-[#059669] bg-[#059669] py-2 text-xs hover:bg-[#047857]"
                            onClick={() => void handleDecision("approve")}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Approve</span>
                          </Button>
                          <Button
                            variant="danger"
                            disabled={actionBusy}
                            className="py-2 text-xs"
                            onClick={() => void handleDecision("reject")}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Reject</span>
                          </Button>
                          <Button
                            variant="ghost"
                            disabled={actionBusy}
                            className="py-2 text-xs"
                            onClick={() => void handleDecision("request-information")}
                          >
                            <MessageSquarePlus className="h-3.5 w-3.5" />
                            <span>Request Docs</span>
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={actionBusy}
                            className="py-2 text-xs"
                            onClick={() => void handleDecision("manual-review")}
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            <span>Manual Review</span>
                          </Button>
                        </div>
                      </Card>
                    </div>

                    {/* Right: QR Details, Extracted vs Issuer Data, 6-Field Comparison, Evidence, Risks, Audit */}
                    <div className="space-y-4 lg:col-span-7">
                      {!ver ? (
                        <EmptyState
                          icon={<QrCode className="h-6 w-6" />}
                          title="PENDING VERIFICATION"
                          description="Click 'Run QR Verify' above to decode embedded QR codes, query the issuer verification source, and build the field-by-field comparison."
                        />
                      ) : (
                        <>
                          {/* Decoded QR Content */}
                          <Card className="space-y-2 p-4">
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">
                                <QrCode className="h-4 w-4 text-[#1D4ED8]" />
                                Decoded QR Content ({ver.decoded_qr_json.length})
                              </h4>
                              <span className="text-[10px] text-[#64748B]">
                                Engine: {String(ver.extracted_json.qr_engine || "opencv")} · Pages:{" "}
                                {String(ver.extracted_json.qr_pages_scanned || 1)}
                              </span>
                            </div>
                            {ver.decoded_qr_json.length === 0 ? (
                              <p className="text-xs text-[#92400E]">
                                No QR code image detected on the certificate pages.
                              </p>
                            ) : (
                              <div className="space-y-2">
                                {ver.decoded_qr_json.map((qr, i) => (
                                  <div
                                    key={i}
                                    className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-2.5 text-xs"
                                  >
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <Badge tone="info">{qr.content_type}</Badge>
                                      <Badge tone={qr.is_https ? "success" : "amber"}>
                                        {qr.is_https ? "HTTPS" : "Non-HTTPS"}
                                      </Badge>
                                      <span className="text-[10px] text-[#64748B]">
                                        Source: {qr.source} {qr.page_number ? `(Page ${qr.page_number})` : ""}
                                      </span>
                                    </div>
                                    <p className="mt-1 font-mono text-[11px] break-all text-[#0B1F3A]">
                                      {qr.raw_content}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </Card>

                          {/* Field-by-Field Comparison */}
                          <Card className="space-y-2.5 p-4">
                            <h4 className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">
                              Field-by-Field Comparison (Certificate vs Official Issuer Record)
                            </h4>
                            <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
                              <table className="w-full text-[11px]">
                                <thead className="bg-[#F8FAFC] text-[#64748B]">
                                  <tr>
                                    <th className="px-2.5 py-2 text-left">Field</th>
                                    <th className="px-2.5 py-2 text-left">Certificate / Submitted</th>
                                    <th className="px-2.5 py-2 text-left">Official Issuer Record</th>
                                    <th className="px-2.5 py-2 text-left">Result</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#E2E8F0]">
                                  {ver.field_comparison_json.map((row) => (
                                    <tr key={row.field}>
                                      <td className="px-2.5 py-2 font-semibold text-[#0B1F3A]">
                                        {row.label}
                                      </td>
                                      <td className="px-2.5 py-2">{row.submitted || "—"}</td>
                                      <td className="px-2.5 py-2">{row.official || "Not published"}</td>
                                      <td className="px-2.5 py-2">
                                        <Badge
                                          tone={
                                            row.status === "match"
                                              ? "success"
                                              : row.status === "not_available"
                                              ? "neutral"
                                              : "danger"
                                          }
                                        >
                                          {row.status === "match"
                                            ? "Match"
                                            : row.status === "not_available"
                                            ? "N/A"
                                            : "Mismatch"}
                                        </Badge>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            <p className="text-xs text-[#334155]">{ver.explanation}</p>
                            <p className="text-xs font-semibold text-[#1D4ED8]">
                              Recommendation: {ver.recommended_action}
                            </p>
                          </Card>

                          {/* Evidence & Timestamps */}
                          <Card className="space-y-2.5 p-4">
                            <h4 className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">
                              Verification Evidence ({ver.evidence.length})
                            </h4>
                            {ver.evidence.length === 0 ? (
                              <p className="text-xs text-[#64748B]">No external evidence retrieved.</p>
                            ) : (
                              <div className="space-y-2">
                                {ver.evidence.map((ev) => (
                                  <div
                                    key={ev.id}
                                    className="space-y-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-bold text-[#0B1F3A]">{ev.source_name}</span>
                                      <div className="flex gap-1.5">
                                        <Badge
                                          tone={
                                            ev.match_status === "match"
                                              ? "success"
                                              : ev.match_status === "mismatch"
                                              ? "danger"
                                              : "amber"
                                          }
                                        >
                                          {ev.match_status}
                                        </Badge>
                                        {ev.is_simulated && <Badge tone="amber">Simulated</Badge>}
                                      </div>
                                    </div>
                                    <p className="text-[11px] text-[#334155]">{ev.snippet}</p>
                                    {ev.source_url && (
                                      <p className="inline-flex items-center gap-1 font-mono text-[10px] break-all text-[#1D4ED8]">
                                        <ExternalLink className="h-3 w-3 shrink-0" />
                                        {ev.source_url}
                                      </p>
                                    )}
                                    <p className="text-[10px] text-[#64748B]">
                                      Retrieved: {formatDateTime(ev.retrieved_at)}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </Card>

                          {/* Risk Indicators */}
                          <Card className="space-y-2 p-4">
                            <h4 className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">
                              Risk Indicators ({ver.risk_indicators_json.length})
                            </h4>
                            {ver.risk_indicators_json.length === 0 ? (
                              <p className="text-xs text-[#059669]">No risk indicators raised.</p>
                            ) : (
                              <div className="space-y-1.5">
                                {ver.risk_indicators_json.map((r, i) => (
                                  <div
                                    key={`${r.code}-${i}`}
                                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5"
                                  >
                                    <div className="flex items-center gap-2">
                                      <Badge tone={riskSeverityTone(r.severity)}>{r.severity}</Badge>
                                      <span className="text-xs font-bold text-[#0B1F3A]">{r.title}</span>
                                    </div>
                                    <p className="mt-1 text-[11px] text-[#475569]">{r.detail}</p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </Card>

                          {/* Audit History */}
                          <Card className="space-y-2 p-4">
                            <h4 className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">
                              Audit History ({detail.audit_logs.length})
                            </h4>
                            <ol className="space-y-1.5 text-[11px]">
                              {detail.audit_logs.map((log) => (
                                <li
                                  key={log.id}
                                  className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-1.5"
                                >
                                  <span>
                                    <strong className="text-[#0B1F3A]">{log.action}</strong>{" "}
                                    <span className="text-[#475569]">({log.actor_role || "system"})</span>:{" "}
                                    {log.detail}
                                  </span>
                                  <span className="text-[10px] text-[#64748B]">
                                    {formatDateTime(log.created_at)}
                                  </span>
                                </li>
                              ))}
                            </ol>
                          </Card>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
