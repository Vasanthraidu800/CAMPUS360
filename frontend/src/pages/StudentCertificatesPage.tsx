import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileUp,
  Info,
  QrCode,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { CertificateFilePreview } from "../components/certificates/CertificateFilePreview";
import {
  CLASSIFICATION_META,
  DEMO_SIMULATED_BANNER,
  FACULTY_STATUS_META,
  formatBytes,
  shortenUrl,
} from "../components/certificates/classificationUi";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Spinner,
  useToast,
} from "../components/ui";
import { api, ApiError, getStoredToken } from "../services/api";
import type {
  CertificateDetail,
  CertificateUploadResponse,
  StudentCertificate,
  StudentCertificateStats,
  StudentCertificatesListResponse,
} from "../types/certificates";
import { formatDateTime } from "../utils/date";

const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");

export function StudentCertificatesPage() {
  const { t } = useTranslation();
  const { showToast } = useToast();

  const [stats, setStats] = useState<StudentCertificateStats | null>(null);
  const [items, setItems] = useState<StudentCertificate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Upload state
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [title, setTitle] = useState("");
  const [certNumber, setCertNumber] = useState("");
  const [issuer, setIssuer] = useState("");
  const [courseName, setCourseName] = useState("");
  const [issueDate, setIssueDate] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [verificationUrl, setVerificationUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadSummary, setUploadSummary] = useState<CertificateUploadResponse | null>(null);

  // Detail modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<CertificateDetail | null>(null);

  // Resubmit state (for rejected / info_requested certificates)
  const [resubmitFile, setResubmitFile] = useState<File | null>(null);
  const [resubmitting, setResubmitting] = useState(false);

  const loadCertificates = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.get<StudentCertificatesListResponse>("/api/certificates/my");
      setStats(res.stats);
      setItems(res.items);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.detail : t("certificates.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadCertificates();
  }, [loadCertificates]);

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (selectedFiles.length === 0 || uploading) return;

    setUploading(true);
    setUploadProgress(0);
    setUploadSummary(null);

    const fd = new FormData();
    selectedFiles.forEach((f) => fd.append("files", f));
    if (selectedFiles.length === 1) {
      if (title.trim()) fd.append("title", title.trim());
      if (certNumber.trim()) fd.append("certificate_number", certNumber.trim());
      if (issuer.trim()) fd.append("issuing_organization", issuer.trim());
      if (courseName.trim()) fd.append("course_name", courseName.trim());
      if (issueDate.trim()) fd.append("issue_date", issueDate.trim());
      if (expiryDate.trim()) fd.append("expiry_date", expiryDate.trim());
      if (verificationUrl.trim()) fd.append("verification_url", verificationUrl.trim());
    }

    try {
      const res = await new Promise<CertificateUploadResponse>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", `${API_BASE}/api/certificates/upload`);
        const token = getStoredToken();
        if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            setUploadProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        };
        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText || "{}");
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(parsed as CertificateUploadResponse);
            } else {
              reject(new Error(parsed.detail || `Upload failed (HTTP ${xhr.status})`));
            }
          } catch {
            reject(new Error(`Upload failed (HTTP ${xhr.status})`));
          }
        };
        xhr.onerror = () => reject(new Error("Network error during upload."));
        xhr.send(fd);
      });

      setUploadSummary(res);
      showToast(
        `${res.uploaded_count} certificate(s) uploaded${res.error_count ? `, ${res.error_count} skipped` : ""}.`,
        res.error_count ? "info" : "success"
      );
      setSelectedFiles([]);
      setTitle("");
      setCertNumber("");
      setIssuer("");
      setCourseName("");
      setIssueDate("");
      setExpiryDate("");
      setVerificationUrl("");
      const input = document.getElementById("cert-file-input") as HTMLInputElement | null;
      if (input) input.value = "";
      await loadCertificates();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Upload failed.", "error");
    } finally {
      setUploading(false);
    }
  };

  const openDetail = async (certId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetail(null);
    setResubmitFile(null);
    try {
      const res = await api.get<CertificateDetail>(`/api/certificates/${certId}/verification`);
      setDetail(res);
    } catch (err) {
      showToast(err instanceof ApiError ? err.detail : "Could not load verification details.", "error");
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleResubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !resubmitFile || resubmitting) return;
    setResubmitting(true);
    try {
      const fd = new FormData();
      fd.append("file", resubmitFile);
      const token = getStoredToken();
      const resp = await fetch(`${API_BASE}/api/certificates/${detail.id}/resubmit`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: fd,
      });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(body.detail || `Resubmission failed (HTTP ${resp.status})`);
      }
      showToast(`Corrected certificate resubmitted (Attempt #${body.attempt_number}).`, "success");
      setResubmitFile(null);
      setDetailOpen(false);
      await loadCertificates();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Resubmission failed.", "error");
    } finally {
      setResubmitting(false);
    }
  };

  const handleDelete = async (cert: StudentCertificate) => {
    try {
      await api.delete(`/api/certificates/${cert.id}`);
      showToast("Certificate deleted.", "success");
      await loadCertificates();
    } catch (err) {
      showToast(err instanceof ApiError ? err.detail : "Could not delete certificate.", "error");
    }
  };

  const canResubmit = (status: string) => status === "rejected" || status === "info_requested";
  const ver = detail?.latest_verification ?? null;

  return (
    <AppShell title={t("nav.myCertificates")}>
      <div className="space-y-6">
        {/* Hero Banner */}
        <section className="hero-navy rounded-3xl p-6 text-white shadow-[0_12px_36px_rgba(11,31,58,0.16)] sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              {stats?.is_demo_mode && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F5B700]/45 bg-[#F5B700]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-[#FDE68A]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {DEMO_SIMULATED_BANNER}
                </span>
              )}
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                {t("certificates.studentTitle")}
              </h2>
              <p className="max-w-2xl text-sm text-[#CBD5E1]">
                Upload PDF, JPG, or PNG certificates. Campus360 automatically detects printed QR codes, compares certificate details against issuer verification records, and shares faculty decisions here.
              </p>
            </div>
          </div>
        </section>

        {/* Tracking KPI Cards */}
        {stats && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Total Submitted", value: stats.total, color: "text-[#0B1F3A]" },
              { label: "Pending Verification", value: stats.pending_ai, color: "text-[#92400E]" },
              { label: "AI Completed", value: stats.ai_completed, color: "text-[#1D4ED8]" },
              { label: "Approved", value: stats.approved, color: "text-[#059669]" },
              { label: "Rejected", value: stats.rejected, color: "text-[#DC2626]" },
              { label: "Docs Requested", value: stats.info_requested, color: "text-[#EA580C]" },
            ].map((kpi) => (
              <Card key={kpi.label} className="p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                  {kpi.label}
                </p>
                <p className={`mt-1.5 text-2xl font-extrabold tabular ${kpi.color}`}>
                  {kpi.value}
                </p>
              </Card>
            ))}
          </div>
        )}

        {/* Upload Form Card */}
        <Card className="space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="icon-tile icon-tile-royal">
              <FileUp className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-[#0B1F3A]">Upload Certificates</h3>
              <p className="text-xs text-[#64748B]">
                PDF, JPG, or PNG (max 10 MB each, up to 10 files). Embedded QR codes are scanned automatically.
              </p>
            </div>
          </div>

          <form onSubmit={handleUpload} className="space-y-4">
            <div className="rounded-2xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5">
              <input
                id="cert-file-input"
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={(e) => setSelectedFiles(Array.from(e.target.files ?? []))}
                className="w-full cursor-pointer text-xs text-[#0B1F3A] file:mr-4 file:rounded-xl file:border-0 file:bg-[#0B1F3A] file:px-4 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-[#132F56]"
              />
              {selectedFiles.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {selectedFiles.map((f, idx) => (
                    <Badge key={`${f.name}-${idx}`} tone="info">
                      {f.name} ({formatBytes(f.size)})
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {selectedFiles.length <= 1 && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Input
                  label="Certificate Title (optional)"
                  value={title}
                  placeholder="e.g. Cloud Architecture Associate"
                  onChange={(e) => setTitle(e.target.value)}
                />
                <Input
                  label="Certificate ID (optional)"
                  value={certNumber}
                  placeholder="e.g. ACA-2026-30941"
                  onChange={(e) => setCertNumber(e.target.value)}
                />
                <Input
                  label="Issuing Organization (optional)"
                  value={issuer}
                  placeholder="e.g. Astra Cloud Academy"
                  onChange={(e) => setIssuer(e.target.value)}
                />
                <Input
                  label="Course / Achievement (optional)"
                  value={courseName}
                  onChange={(e) => setCourseName(e.target.value)}
                />
                <Input
                  label="Issue Date (optional)"
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                />
                <Input
                  label="Expiry Date (optional)"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                />
                <div className="sm:col-span-2 lg:col-span-3">
                  <Input
                    label="Official Verification URL (optional — QR code preferred)"
                    type="url"
                    value={verificationUrl}
                    placeholder="https://..."
                    onChange={(e) => setVerificationUrl(e.target.value)}
                  />
                </div>
              </div>
            )}

            {uploading && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-[#0B1F3A]">
                  <span>Uploading securely...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                  <div
                    className="h-full bg-[#1D4ED8] transition-all"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {uploadSummary && uploadSummary.items.some((i) => i.status !== "uploaded") && (
              <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                {uploadSummary.items
                  .filter((i) => i.status !== "uploaded")
                  .map((i, idx) => (
                    <p key={idx}>
                      <strong>{i.filename}:</strong> {i.detail}
                    </p>
                  ))}
              </div>
            )}

            <Button type="submit" disabled={uploading || selectedFiles.length === 0}>
              {uploading ? <Spinner size="sm" /> : <FileUp className="h-4 w-4" />}
              <span>
                {uploading
                  ? "Uploading..."
                  : selectedFiles.length > 1
                  ? `Upload ${selectedFiles.length} Certificates`
                  : "Upload Certificate"}
              </span>
            </Button>
          </form>
        </Card>

        {/* Submitted Certificates List */}
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Spinner size="md" />
          </div>
        ) : loadError ? (
          <Card className="border-[#FECACA] bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{loadError}</p>
            <Button variant="ghost" className="mt-3" onClick={() => void loadCertificates()}>
              {t("common.retry")}
            </Button>
          </Card>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Award className="h-6 w-6" />}
            title="No certificates submitted yet"
            description="Upload your PDF, JPG, or PNG certificates above to track QR verification and faculty decisions."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {items.map((cert) => {
              const clsMeta = cert.ai_classification
                ? CLASSIFICATION_META[cert.ai_classification]
                : CLASSIFICATION_META.PENDING;
              const facMeta = FACULTY_STATUS_META[cert.faculty_status];
              const canDelete =
                cert.faculty_status === "pending" ||
                cert.faculty_status === "info_requested";
              return (
                <Card key={cert.id} className="card-hover flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="truncate text-sm font-bold text-[#0B1F3A]">
                          {cert.title}
                        </h4>
                        {cert.attempt_number > 1 && (
                          <Badge tone="info">Attempt #{cert.attempt_number}</Badge>
                        )}
                      </div>
                      <p className="truncate text-xs text-[#64748B]">
                        {cert.issuing_organization || "Issuer pending extraction"}
                      </p>
                    </div>
                    <Badge tone={facMeta.tone}>{facMeta.label}</Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={clsMeta.tone}>
                      {cert.ai_status === "pending" && <Clock className="mr-1 h-3 w-3" />}
                      {clsMeta.label}
                    </Badge>
                    {cert.qr_verification_url ? (
                      <Badge tone="info">
                        <QrCode className="mr-1 h-3 w-3" />
                        QR Detected
                      </Badge>
                    ) : (
                      <Badge tone="neutral">No QR</Badge>
                    )}
                    {cert.certificate_number && (
                      <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 font-mono text-[10px] text-[#475569]">
                        {cert.certificate_number}
                      </span>
                    )}
                    {cert.is_simulated && <Badge tone="amber">Simulated Demo</Badge>}
                  </div>

                  {cert.mismatch_count > 0 && (
                    <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                      <p className="font-bold">
                        {cert.mismatch_count} field mismatch{cert.mismatch_count > 1 ? "es" : ""} vs issuer record:
                      </p>
                      <ul className="mt-1 list-disc pl-4 text-[11px]">
                        {cert.mismatches_preview.map((m, i) => (
                          <li key={i}>{m}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {cert.faculty_feedback && (
                    <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#334155]">
                      <span className="font-semibold text-[#0B1F3A]">Faculty decision note: </span>
                      {cert.faculty_feedback}
                    </div>
                  )}

                  <div className="mt-auto flex items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3">
                    <span className="text-[11px] text-[#64748B]">
                      {formatDateTime(cert.created_at)}
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        className="px-2.5 py-1 text-xs"
                        onClick={() => void openDetail(cert.id)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>{canResubmit(cert.faculty_status) ? "View / Resubmit" : "QR Report"}</span>
                      </Button>
                      {canDelete && (
                        <Button
                          variant="danger"
                          className="px-2.5 py-1 text-xs"
                          onClick={() => void handleDelete(cert)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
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

      {/* Student QR Verification Detail & Resubmission Modal */}
      {detailOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-[#E2E8F0] bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-[#0B1F3A] px-6 py-4 text-white">
              <div className="min-w-0">
                <h3 className="truncate text-base font-bold">
                  {detail?.title || "Certificate QR Verification"}
                </h3>
                <p className="text-xs text-[#CBD5E1]">
                  Verification status, decoded QR evidence, and faculty decision
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailOpen(false)}
                className="cursor-pointer rounded-xl p-1.5 text-[#CBD5E1] hover:bg-white/10 hover:text-white"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-5 overflow-y-auto p-6">
              {detailLoading || !detail ? (
                <div className="flex justify-center py-12">
                  <Spinner size="md" />
                </div>
              ) : (
                <>
                  {detail.is_simulated && (
                    <div className="flex items-center gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs font-bold text-[#92400E]">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>{DEMO_SIMULATED_BANNER}</span>
                    </div>
                  )}

                  {/* Official Status Banner */}
                  {(() => {
                    const meta =
                      CLASSIFICATION_META[detail.ai_classification ?? "PENDING"] ??
                      CLASSIFICATION_META.MANUAL_REVIEW;
                    const bannerText = ver?.status_banner || detail.status_banner || meta.defaultBanner;
                    return (
                      <div className={`rounded-2xl border px-4 py-3 text-xs font-bold ${meta.bannerClass}`}>
                        {bannerText}
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                    <div className="space-y-4">
                      <CertificateFilePreview
                        certificateId={detail.id}
                        filename={detail.original_filename}
                        contentType={detail.content_type}
                      />

                      {canResubmit(detail.faculty_status) && (
                        <Card className="space-y-3 border-[#FDBA74] bg-[#FFF7ED]">
                          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#9A3412]">
                            <RefreshCw className="h-3.5 w-3.5" />
                            Resubmit Corrected Certificate
                          </h4>
                          <p className="text-[11px] text-[#7C2D12]">
                            Upload a clearer scan or corrected official document to submit Attempt #{detail.attempt_number + 1} for faculty review.
                          </p>
                          <form onSubmit={handleResubmit} className="space-y-2.5">
                            <input
                              type="file"
                              required
                              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                              onChange={(e) => setResubmitFile(e.target.files?.[0] ?? null)}
                              className="w-full text-xs text-[#0B1F3A] file:mr-3 file:rounded-lg file:border-0 file:bg-[#0B1F3A] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                            />
                            <Button
                              type="submit"
                              disabled={!resubmitFile || resubmitting}
                              className="px-3.5 py-2 text-xs"
                            >
                              {resubmitting ? <Spinner size="sm" /> : <FileUp className="h-3.5 w-3.5" />}
                              <span>Submit Corrected File</span>
                            </Button>
                          </form>
                        </Card>
                      )}
                    </div>

                    <div className="space-y-4">
                      <div className="flex flex-wrap gap-2">
                        <Badge tone={FACULTY_STATUS_META[detail.faculty_status].tone}>
                          {detail.faculty_status === "approved" && <CheckCircle2 className="mr-1 h-3 w-3" />}
                          {detail.faculty_status === "rejected" && <XCircle className="mr-1 h-3 w-3" />}
                          Faculty: {FACULTY_STATUS_META[detail.faculty_status].label}
                        </Badge>
                        <Badge tone={CLASSIFICATION_META[detail.ai_classification ?? "PENDING"].tone}>
                          {CLASSIFICATION_META[detail.ai_classification ?? "PENDING"].label}
                        </Badge>
                      </div>

                      {/* Decoded QR Box */}
                      <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs space-y-1.5">
                        <p className="flex items-center gap-1.5 font-bold text-[#0B1F3A]">
                          <QrCode className="h-4 w-4 text-[#1D4ED8]" />
                          Decoded QR Verification Target
                        </p>
                        {ver?.qr_url || detail.qr_verification_url ? (
                          <p className="flex items-center gap-1.5 font-mono text-[11px] text-[#1D4ED8] break-all">
                            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                            {ver?.qr_url || detail.qr_verification_url}
                          </p>
                        ) : (
                          <p className="text-[11px] text-[#64748B]">
                            No readable QR code was detected on this certificate ({shortenUrl(detail.verification_url) || "no official URL provided"}).
                          </p>
                        )}
                      </div>

                      {/* Field-by-field comparison */}
                      {ver && ver.field_comparison_json.length > 0 && (
                        <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
                          <table className="w-full text-[11px]">
                            <thead className="bg-[#F8FAFC] text-[#64748B]">
                              <tr>
                                <th className="px-2.5 py-2 text-left">Field</th>
                                <th className="px-2.5 py-2 text-left">Certificate</th>
                                <th className="px-2.5 py-2 text-left">Issuer Record</th>
                                <th className="px-2.5 py-2 text-left">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2E8F0]">
                              {ver.field_comparison_json.map((row) => (
                                <tr key={row.field}>
                                  <td className="px-2.5 py-2 font-semibold text-[#0B1F3A]">
                                    {row.label}
                                  </td>
                                  <td className="px-2.5 py-2">{row.submitted || "—"}</td>
                                  <td className="px-2.5 py-2">{row.official || "—"}</td>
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
                      )}

                      {detail.faculty_feedback && (
                        <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-3 text-xs text-[#0B1F3A]">
                          <p className="flex items-center gap-1.5 font-bold text-[#1D4ED8]">
                            <Info className="h-3.5 w-3.5" /> Faculty Feedback
                          </p>
                          <p className="mt-1">{detail.faculty_feedback}</p>
                        </div>
                      )}

                      {ver && (
                        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#334155]">
                          <p className="font-bold text-[#0B1F3A]">Verification Explanation</p>
                          <p className="mt-1">{ver.explanation}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
