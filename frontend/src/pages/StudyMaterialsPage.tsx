import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BookOpen,
  Download,
  Eye,
  FileText,
  Search,
  X,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Spinner,
  useToast,
} from "../components/ui";
import {
  api,
  ApiError,
  downloadAuthenticatedFile,
} from "../services/api";
import type { DocumentDetail, DocumentListItem } from "../types/assistant";
import { formatDateOnly } from "../utils/date";

export function StudyMaterialsPage() {
  const { t } = useTranslation();
  const { showToast } = useToast();

  const [docs, setDocs] = useState<DocumentListItem[]>([]);
  const [query, setQuery] = useState("");
  const [courseFilter, setCourseFilter] = useState("__all__");
  const [categoryFilter, setCategoryFilter] = useState("__all__");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentDetail | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState("");
  const [aiQuestion, setAiQuestion] = useState("");
  const [aiAnswer, setAiAnswer] = useState("");

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<DocumentListItem[]>("/api/documents");
      setDocs(data);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : t("materialsPage.loadError")
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const courses = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of docs) {
      if (d.course_id) {
        map.set(
          d.course_id,
          `${d.course_code ?? d.course_id} · ${d.course_name ?? ""}`.trim()
        );
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [docs]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const d of docs) {
      if (d.category) set.add(d.category);
    }
    return Array.from(set).sort();
  }, [docs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs.filter((d) => {
      if (courseFilter === "__general__" && d.course_id) return false;
      if (
        courseFilter !== "__all__" &&
        courseFilter !== "__general__" &&
        d.course_id !== courseFilter
      ) {
        return false;
      }
      if (categoryFilter !== "__all__" && d.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        (d.description ?? "").toLowerCase().includes(q) ||
        (d.course_code ?? "").toLowerCase().includes(q) ||
        (d.course_name ?? "").toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        d.source.toLowerCase().includes(q) ||
        (d.original_filename ?? "").toLowerCase().includes(q)
      );
    });
  }, [docs, query, courseFilter, categoryFilter]);

  const openPreview = async (docId: string) => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewDoc(null);
    try {
      const detail = await api.get<DocumentDetail>(`/api/documents/${docId}`);
      setPreviewDoc(detail);
    } catch (err) {
      setPreviewError(
        err instanceof ApiError ? err.detail : t("materialsPage.previewError")
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownload = async (doc: DocumentListItem | DocumentDetail) => {
    if (!doc.has_file || downloadingId) return;
    setDownloadingId(doc.id);
    try {
      await downloadAuthenticatedFile(
        `/api/documents/${doc.id}/download`,
        doc.original_filename || `${doc.id}.txt`
      );
      showToast(t("materialsPage.downloadStarted"), "success");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("materialsPage.downloadError"),
        "error"
      );
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <AppShell title={t("routes.materials.title")}>
      <div className="space-y-5">
        <p className="text-sm text-[#475569]">
          {t("routes.materials.subtitle")}
        </p>

        {/* Search & Filters */}
        <div className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <label htmlFor="materials-search" className="sr-only">
                {t("materialsPage.searchLabel")}
              </label>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input
                id="materials-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("materialsPage.searchPlaceholder")}
                className="w-full rounded-xl border border-[#E2E8F0] bg-white py-2.5 pl-10 pr-4 text-sm text-[#0B1F3A] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
              />
            </div>

            <select
              aria-label={t("materialsPage.categoryFilter")}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full sm:w-48 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm text-[#0B1F3A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
            >
              <option value="__all__">{t("materialsPage.allCategories")}</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {/* Subject Filter Pills */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCourseFilter("__all__")}
              aria-pressed={courseFilter === "__all__"}
              className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer ${
                courseFilter === "__all__"
                  ? "border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-[0_4px_14px_rgba(29,78,216,0.25)]"
                  : "border-[#E2E8F0] bg-white text-[#0B1F3A] hover:bg-[#EFF6FF]"
              }`}
            >
              {t("materialsPage.allSubjects")}
            </button>
            {courses.map(([cid, label]) => (
              <button
                key={cid}
                type="button"
                onClick={() => setCourseFilter(cid)}
                aria-pressed={courseFilter === cid}
                className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer ${
                  courseFilter === cid
                    ? "border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-[0_4px_14px_rgba(29,78,216,0.25)]"
                    : "border-[#E2E8F0] bg-white text-[#0B1F3A] hover:bg-[#EFF6FF]"
                }`}
              >
                {label.split(" · ")[0]}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setCourseFilter("__general__")}
              aria-pressed={courseFilter === "__general__"}
              className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer ${
                courseFilter === "__general__"
                  ? "border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-[0_4px_14px_rgba(29,78,216,0.25)]"
                  : "border-[#E2E8F0] bg-white text-[#0B1F3A] hover:bg-[#EFF6FF]"
              }`}
            >
              {t("materialsPage.generalCirculars")}
            </button>
          </div>
        </div>

        {loading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <Card key={n} className="h-36 animate-pulse bg-[#EEF2F6]">
                <div className="h-full w-full" />
              </Card>
            ))}
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#DC2626]/40 bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
            <Button variant="ghost" onClick={() => void loadDocuments()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && filtered.length === 0 && (
          <EmptyState
            icon={<BookOpen className="h-5 w-5" />}
            title={t("materialsPage.emptyTitle")}
            description={t("materialsPage.emptyDescription")}
          />
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((doc) => {
              const ext = doc.original_filename?.split(".").pop()?.toUpperCase();
              return (
                <Card key={doc.id} className="flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      {doc.course_code ? (
                        <Badge tone="amber">{doc.course_code}</Badge>
                      ) : (
                        <Badge tone="navy">{doc.category}</Badge>
                      )}
                      {ext && <Badge tone="neutral">{ext}</Badge>}
                    </div>
                    <h2 className="text-sm font-semibold text-[#0B1F3A]">
                      {doc.title}
                    </h2>
                    {doc.course_name && (
                      <p className="text-xs font-medium text-[#64748B]">
                        {doc.course_name}
                      </p>
                    )}
                    {doc.description && (
                      <p className="line-clamp-3 text-xs text-[#475569]">
                        {doc.description}
                      </p>
                    )}
                    <p className="text-[11px] text-[#64748B]">
                      {formatDateOnly(doc.doc_date)} · {doc.source}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 border-t border-[#E2E8F0] pt-3">
                    <Button
                      variant="ghost"
                      className="min-h-9 flex-1 px-3 py-1.5 text-xs"
                      onClick={() => void openPreview(doc.id)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>{t("materialsPage.openBtn")}</span>
                    </Button>
                    {doc.has_file && (
                      <Button
                        className="min-h-9 flex-1 px-3 py-1.5 text-xs"
                        disabled={downloadingId === doc.id}
                        onClick={() => void handleDownload(doc)}
                      >
                        {downloadingId === doc.id ? (
                          <Spinner size="sm" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        <span>{t("materialsPage.downloadBtn")}</span>
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Preview Modal */}
      {previewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="material-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop p-4"
        >
          <Card className="max-h-[85vh] w-full max-w-2xl overflow-y-auto p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap gap-1.5">
                  {previewDoc?.course_code && (
                    <Badge tone="amber">{previewDoc.course_code}</Badge>
                  )}
                  {previewDoc && (
                    <Badge tone="neutral">{previewDoc.category}</Badge>
                  )}
                </div>
                <h2
                  id="material-modal-title"
                  className="text-lg font-semibold text-[#0B1F3A]"
                >
                  {previewDoc?.title ?? t("materialsPage.previewTitle")}
                </h2>
              </div>
              <button
                type="button"
                aria-label={t("common.close")}
                onClick={() => setPreviewOpen(false)}
                className="rounded-lg p-1 text-[#0B1F3A] hover:bg-[#EFF6FF] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {previewLoading && (
              <div className="flex items-center gap-2.5 py-8 text-sm text-[#475569]">
                <Spinner size="sm" />
                <span>{t("common.loading")}</span>
              </div>
            )}

            {previewError && (
              <p className="text-sm font-medium text-[#B91C1C]">
                {previewError}
              </p>
            )}

            {previewDoc && (
              <>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B]">
                  <span className="inline-flex items-center gap-1">
                    <FileText className="h-3.5 w-3.5" />
                    {previewDoc.original_filename || previewDoc.source}
                  </span>
                  <span>{formatDateOnly(previewDoc.doc_date)}</span>
                  <span>{previewDoc.source}</span>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                  <p className="whitespace-pre-line text-sm leading-relaxed text-[#0B1F3A]">
                    {previewDoc.content_text}
                  </p>
                </div>
                <div className="space-y-3 rounded-xl border border-[#F5D98B]/40 bg-[#FFFBEB] p-4">
                  <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" onClick={() => void (async () => {
                      try {
                        const r = await api.post<{summary:string}>("/api/assistant/notes-summary", { document_id: previewDoc.id });
                        setAiSummary(r.summary);
                      } catch (err) { showToast(err instanceof ApiError ? err.detail : t("materialsPage.loadError"), "error"); }
                    })()}>{t("final.summarize")}</Button>
                  </div>
                  {aiSummary && <p className="text-sm text-[#0B1F3A]"><strong>{t("final.summary")}:</strong> {aiSummary}</p>}
                  <div className="flex flex-wrap gap-2">
                    <input aria-label={t("final.askNotes")} placeholder={t("final.askNotes")} value={aiQuestion}
                      onChange={(e) => setAiQuestion(e.target.value)}
                      className="min-w-0 flex-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm" />
                    <Button onClick={() => void (async () => {
                      try {
                        const r = await api.post<{answer:string}>("/api/assistant/notes-ask", { document_id: previewDoc.id, question: aiQuestion });
                        setAiAnswer(r.answer);
                      } catch (err) { showToast(err instanceof ApiError ? err.detail : t("materialsPage.loadError"), "error"); }
                    })()}>{t("final.ask")}</Button>
                  </div>
                  {aiAnswer && <p className="text-sm text-[#0B1F3A]">{aiAnswer}</p>}
                </div>
                {previewDoc.has_file && (
                  <div className="flex justify-end">
                    <Button
                      disabled={downloadingId === previewDoc.id}
                      onClick={() => void handleDownload(previewDoc)}
                    >
                      <Download className="h-4 w-4" />
                      <span>{t("materialsPage.downloadBtn")}</span>
                    </Button>
                  </div>
                )}
              </>
            )}
          </Card>
        </div>
      )}
    </AppShell>
  );
}
