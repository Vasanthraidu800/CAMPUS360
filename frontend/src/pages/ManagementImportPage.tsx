import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  FileUp,
  RotateCcw,
  Trash2,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { Badge, Button, Card, Input, Spinner, useToast } from "../components/ui";
import { api, ApiError } from "../services/api";
import type {
  PdfImportConfirmResponse,
  PdfImportPreviewResponse,
  StructuredImportData,
} from "../types/pdfImport";

type SectionKey = keyof StructuredImportData;

export function ManagementImportPage() {
  const { t } = useTranslation();
  const { showToast } = useToast();

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Circular");
  const [docDate, setDocDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [extracting, setExtracting] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [preview, setPreview] = useState<PdfImportPreviewResponse | null>(null);
  const [draft, setDraft] = useState<StructuredImportData | null>(null);
  const [confirmed, setConfirmed] = useState<PdfImportConfirmResponse | null>(
    null
  );

  const handleExtract = async (e: FormEvent) => {
    e.preventDefault();
    if (!file || extracting) return;
    setExtracting(true);
    setConfirmed(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (title.trim()) fd.append("title", title.trim());
      fd.append("category", category.trim() || "Circular");
      fd.append("doc_date", docDate);

      const res = await api.post<PdfImportPreviewResponse>(
        "/api/management/import/pdf",
        fd
      );
      setPreview(res);
      setDraft(res.data);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("pdfImport.errorUpload"),
        "error"
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleConfirm = async () => {
    if (!preview || !draft || confirming) return;
    setConfirming(true);
    try {
      const res = await api.post<PdfImportConfirmResponse>(
        "/api/management/import/confirm",
        {
          import_id: preview.import_id,
          filename: preview.filename,
          title: preview.title,
          category: preview.category,
          doc_date: preview.doc_date,
          extracted_text: preview.extracted_text,
          data: draft,
        }
      );
      setConfirmed(res);
      showToast(
        t("pdfImport.successSummary", {
          title: res.document_title,
          chunks: res.chunks_indexed,
        }),
        "success"
      );
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("pdfImport.errorConfirm"),
        "error"
      );
    } finally {
      setConfirming(false);
    }
  };

  const resetAll = () => {
    setFile(null);
    setPreview(null);
    setDraft(null);
    setConfirmed(null);
  };

  const updateRow = <K extends SectionKey>(
    section: K,
    index: number,
    patch: Partial<StructuredImportData[K][number]>
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const copy = [...prev[section]] as StructuredImportData[K];
      copy[index] = { ...copy[index], ...patch };
      return { ...prev, [section]: copy };
    });
  };

  const removeRow = <K extends SectionKey>(section: K, index: number) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const filtered = prev[section].filter((_, i) => i !== index);
      return { ...prev, [section]: filtered };
    });
  };

  const cellInputCls =
    "w-full min-w-0 rounded-lg border border-[#202344]/20 bg-white px-2.5 py-1.5 text-xs text-[#202344]";

  return (
    <AppShell title={t("pdfImport.pageTitle")}>
      <div className="space-y-6">
        <p className="text-sm text-[#202344]">{t("pdfImport.pageSubtitle")}</p>

        {/* Step 1: Upload Form */}
        {!preview && !confirmed && (
          <Card>
            <form
              onSubmit={handleExtract}
              className="grid grid-cols-1 gap-4 sm:grid-cols-2"
            >
              <div className="sm:col-span-2 flex flex-col gap-1.5">
                <label
                  htmlFor="pdf-import-file"
                  className="text-sm font-medium text-[#202344]"
                >
                  {t("pdfImport.fileLabel")}
                </label>
                <input
                  id="pdf-import-file"
                  type="file"
                  accept=".pdf,application/pdf"
                  required
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  className="rounded-xl border border-[#202344]/20 bg-white px-3 py-2 text-xs text-[#202344]"
                />
              </div>

              <Input
                label={t("pdfImport.titleLabel")}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <Input
                label={t("pdfImport.categoryLabel")}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
              <Input
                label={t("pdfImport.dateLabel")}
                type="date"
                required
                value={docDate}
                onChange={(e) => setDocDate(e.target.value)}
              />

              <div className="sm:col-span-2">
                <Button type="submit" disabled={extracting || !file}>
                  {extracting ? (
                    <>
                      <Spinner size="sm" />
                      <span>{t("pdfImport.extracting")}</span>
                    </>
                  ) : (
                    <>
                      <FileUp className="h-4 w-4" />
                      <span>{t("pdfImport.uploadBtn")}</span>
                    </>
                  )}
                </Button>
              </div>
            </form>
          </Card>
        )}

        {/* Step 2: Editable Preview */}
        {preview && draft && !confirmed && (
          <div className="space-y-5">
            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#202344]">
                  {t("pdfImport.previewTitle")}: {preview.title}
                </h2>
                <p className="text-xs text-[#5B5E7A]">
                  {preview.filename} · {preview.doc_date}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" onClick={resetAll}>
                  <RotateCcw className="h-4 w-4" />
                  <span>{t("pdfImport.resetBtn")}</span>
                </Button>
                <Button
                  disabled={confirming}
                  onClick={() => void handleConfirm()}
                >
                  {confirming ? (
                    <>
                      <Spinner size="sm" />
                      <span>{t("pdfImport.confirming")}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{t("pdfImport.confirmBtn")}</span>
                    </>
                  )}
                </Button>
              </div>
            </Card>

            {preview.warnings.length > 0 && (
              <Card className="border-[#5146E5] bg-[#FFFBEB] space-y-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#78350F]">
                  <AlertTriangle className="h-4 w-4 text-[#4338CA]" />
                  <span>{t("pdfImport.warningsTitle")}</span>
                </h3>
                <ul className="list-disc pl-5 space-y-1 text-xs text-[#78350F]">
                  {preview.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </Card>
            )}

            {/* Notices */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#202344]">
                  {t("pdfImport.sections.notices")}
                </h3>
                <Badge tone="navy">{draft.notices.length}</Badge>
              </div>
              {draft.notices.length === 0 ? (
                <p className="text-xs text-[#5B5E7A]">
                  {t("pdfImport.emptySection")}
                </p>
              ) : (
                <div className="space-y-3">
                  {draft.notices.map((n, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 gap-2 rounded-xl border border-[#202344]/10 bg-[#F7F7FC] p-3 sm:grid-cols-4"
                    >
                      <input
                        aria-label={t("pdfImport.cols.title")}
                        value={n.title}
                        onChange={(e) =>
                          updateRow("notices", idx, { title: e.target.value })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.body")}
                        value={n.body}
                        onChange={(e) =>
                          updateRow("notices", idx, { body: e.target.value })
                        }
                        className={`${cellInputCls} sm:col-span-2`}
                      />
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={t("pdfImport.cols.priority")}
                          value={n.priority}
                          onChange={(e) =>
                            updateRow("notices", idx, {
                              priority: e.target.value,
                            })
                          }
                          className={cellInputCls}
                        >
                          <option value="normal">normal</option>
                          <option value="emergency">emergency</option>
                        </select>
                        <button
                          type="button"
                          aria-label={t("pdfImport.removeRow")}
                          onClick={() => removeRow("notices", idx)}
                          className="rounded-lg p-1.5 text-[#B91C1C] hover:bg-[#FEE2E2]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Timetable Entries */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#202344]">
                  {t("pdfImport.sections.timetable_entries")}
                </h3>
                <Badge tone="navy">{draft.timetable_entries.length}</Badge>
              </div>
              {draft.timetable_entries.length === 0 ? (
                <p className="text-xs text-[#5B5E7A]">
                  {t("pdfImport.emptySection")}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {draft.timetable_entries.map((row, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-2 gap-2 rounded-xl border border-[#202344]/10 bg-[#F7F7FC] p-3 sm:grid-cols-7"
                    >
                      <input
                        aria-label={t("pdfImport.cols.section")}
                        value={row.section}
                        onChange={(e) =>
                          updateRow("timetable_entries", idx, {
                            section: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.day")}
                        value={row.day_of_week}
                        onChange={(e) =>
                          updateRow("timetable_entries", idx, {
                            day_of_week: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.period")}
                        value={String(row.period)}
                        onChange={(e) =>
                          updateRow("timetable_entries", idx, {
                            period: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.subject")}
                        value={row.subject_code}
                        onChange={(e) =>
                          updateRow("timetable_entries", idx, {
                            subject_code: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.faculty")}
                        value={row.faculty_name}
                        onChange={(e) =>
                          updateRow("timetable_entries", idx, {
                            faculty_name: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.room")}
                        value={row.room}
                        onChange={(e) =>
                          updateRow("timetable_entries", idx, {
                            room: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <button
                        type="button"
                        aria-label={t("pdfImport.removeRow")}
                        onClick={() => removeRow("timetable_entries", idx)}
                        className="justify-self-end rounded-lg p-1.5 text-[#B91C1C] hover:bg-[#FEE2E2]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Attendance Records */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#202344]">
                  {t("pdfImport.sections.attendance_records")}
                </h3>
                <Badge tone="navy">{draft.attendance_records.length}</Badge>
              </div>
              {draft.attendance_records.length === 0 ? (
                <p className="text-xs text-[#5B5E7A]">
                  {t("pdfImport.emptySection")}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {draft.attendance_records.map((row, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-2 gap-2 rounded-xl border border-[#202344]/10 bg-[#F7F7FC] p-3 sm:grid-cols-5"
                    >
                      <input
                        aria-label={t("pdfImport.cols.roll")}
                        value={row.student_roll}
                        onChange={(e) =>
                          updateRow("attendance_records", idx, {
                            student_roll: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.subject")}
                        value={row.subject_code}
                        onChange={(e) =>
                          updateRow("attendance_records", idx, {
                            subject_code: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        type="number"
                        min={0}
                        aria-label={t("pdfImport.cols.held")}
                        value={row.classes_held}
                        onChange={(e) =>
                          updateRow("attendance_records", idx, {
                            classes_held: Number(e.target.value) || 0,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        type="number"
                        min={0}
                        aria-label={t("pdfImport.cols.attended")}
                        value={row.classes_attended}
                        onChange={(e) =>
                          updateRow("attendance_records", idx, {
                            classes_attended: Number(e.target.value) || 0,
                          })
                        }
                        className={cellInputCls}
                      />
                      <button
                        type="button"
                        aria-label={t("pdfImport.removeRow")}
                        onClick={() => removeRow("attendance_records", idx)}
                        className="justify-self-end rounded-lg p-1.5 text-[#B91C1C] hover:bg-[#FEE2E2]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Events */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#202344]">
                  {t("pdfImport.sections.events")}
                </h3>
                <Badge tone="navy">{draft.events.length}</Badge>
              </div>
              {draft.events.length === 0 ? (
                <p className="text-xs text-[#5B5E7A]">
                  {t("pdfImport.emptySection")}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {draft.events.map((row, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 gap-2 rounded-xl border border-[#202344]/10 bg-[#F7F7FC] p-3 sm:grid-cols-5"
                    >
                      <input
                        aria-label={t("pdfImport.cols.title")}
                        value={row.title}
                        onChange={(e) =>
                          updateRow("events", idx, { title: e.target.value })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.date")}
                        value={row.date}
                        onChange={(e) =>
                          updateRow("events", idx, { date: e.target.value })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.venue")}
                        value={row.venue}
                        onChange={(e) =>
                          updateRow("events", idx, { venue: e.target.value })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.description")}
                        value={row.description}
                        onChange={(e) =>
                          updateRow("events", idx, {
                            description: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <button
                        type="button"
                        aria-label={t("pdfImport.removeRow")}
                        onClick={() => removeRow("events", idx)}
                        className="justify-self-end rounded-lg p-1.5 text-[#B91C1C] hover:bg-[#FEE2E2]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Assignments */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#202344]">
                  {t("pdfImport.sections.assignments")}
                </h3>
                <Badge tone="navy">{draft.assignments.length}</Badge>
              </div>
              {draft.assignments.length === 0 ? (
                <p className="text-xs text-[#5B5E7A]">
                  {t("pdfImport.emptySection")}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {draft.assignments.map((row, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 gap-2 rounded-xl border border-[#202344]/10 bg-[#F7F7FC] p-3 sm:grid-cols-5"
                    >
                      <input
                        aria-label={t("pdfImport.cols.title")}
                        value={row.title}
                        onChange={(e) =>
                          updateRow("assignments", idx, {
                            title: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.subject")}
                        value={row.subject_code}
                        onChange={(e) =>
                          updateRow("assignments", idx, {
                            subject_code: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.dueDate")}
                        value={row.due_date}
                        onChange={(e) =>
                          updateRow("assignments", idx, {
                            due_date: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.description")}
                        value={row.description}
                        onChange={(e) =>
                          updateRow("assignments", idx, {
                            description: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <button
                        type="button"
                        aria-label={t("pdfImport.removeRow")}
                        onClick={() => removeRow("assignments", idx)}
                        className="justify-self-end rounded-lg p-1.5 text-[#B91C1C] hover:bg-[#FEE2E2]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Services */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#202344]">
                  {t("pdfImport.sections.services")}
                </h3>
                <Badge tone="navy">{draft.services.length}</Badge>
              </div>
              {draft.services.length === 0 ? (
                <p className="text-xs text-[#5B5E7A]">
                  {t("pdfImport.emptySection")}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {draft.services.map((row, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 gap-2 rounded-xl border border-[#202344]/10 bg-[#F7F7FC] p-3 sm:grid-cols-5"
                    >
                      <input
                        aria-label={t("pdfImport.cols.serviceName")}
                        value={row.name}
                        onChange={(e) =>
                          updateRow("services", idx, { name: e.target.value })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.office")}
                        value={row.office_name}
                        onChange={(e) =>
                          updateRow("services", idx, {
                            office_name: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.description")}
                        value={row.description}
                        onChange={(e) =>
                          updateRow("services", idx, {
                            description: e.target.value,
                          })
                        }
                        className={cellInputCls}
                      />
                      <input
                        aria-label={t("pdfImport.cols.requiredDocs")}
                        value={row.required_documents.join(", ")}
                        onChange={(e) =>
                          updateRow("services", idx, {
                            required_documents: e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        className={cellInputCls}
                      />
                      <button
                        type="button"
                        aria-label={t("pdfImport.removeRow")}
                        onClick={() => removeRow("services", idx)}
                        className="justify-self-end rounded-lg p-1.5 text-[#B91C1C] hover:bg-[#FEE2E2]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}

        {/* Step 3: Confirmation Summary */}
        {confirmed && (
          <Card className="space-y-4 border-[#22C55E]/40 bg-[#F0FDF4]">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#166534]" />
              <div>
                <h2 className="text-base font-semibold text-[#166534]">
                  {t("pdfImport.successTitle")}
                </h2>
                <p className="mt-1 text-sm text-[#166534]">
                  {t("pdfImport.successSummary", {
                    title: confirmed.document_title,
                    chunks: confirmed.chunks_indexed,
                  })}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {Object.entries(confirmed.written_counts).map(([sec, count]) => (
                <Badge key={sec} tone="navy">
                  {t(`pdfImport.sections.${sec}`)}: {count}
                </Badge>
              ))}
            </div>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <Link
                to="/assistant"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#202344] px-4 py-2 text-xs font-semibold text-white hover:bg-[#5146E5]"
              >
                <Bot className="h-4 w-4 text-[#5146E5]" />
                <span>{t("pdfImport.askAssistantLink")}</span>
              </Link>
              <Button variant="ghost" onClick={resetAll}>
                {t("pdfImport.importAnother")}
              </Button>
            </div>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
