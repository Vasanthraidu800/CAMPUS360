import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  ExternalLink,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Spinner,
  useToast,
} from "../components/ui";
import { api, ApiError } from "../services/api";
import type {
  StudentNoteItem,
  TimetableEntry,
} from "../types/academics";
import { formatDateTime } from "../utils/date";

function isSafeHttpUrl(url: string | null): boolean {
  if (!url) return false;
  return url.startsWith("https://") || url.startsWith("http://");
}

export function NotesPage() {
  const { t } = useTranslation();
  const { showToast } = useToast();

  const [notes, setNotes] = useState<StudentNoteItem[]>([]);
  const [courses, setCourses] = useState<{ id: string; code: string; name: string }[]>([]);
  const [query, setQuery] = useState("");
  const [courseFilter, setCourseFilter] = useState("__all__");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<StudentNoteItem | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [courseId, setCourseId] = useState("");
  const [resourceUrl, setResourceUrl] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [noteList, tt] = await Promise.all([
        api.get<StudentNoteItem[]>("/api/notes"),
        api.get<TimetableEntry[]>("/api/timetable/me").catch(() => []),
      ]);
      setNotes(noteList);

      const courseMap = new Map<string, { id: string; code: string; name: string }>();
      for (const e of tt) {
        if (!courseMap.has(e.course_id)) {
          courseMap.set(e.course_id, {
            id: e.course_id,
            code: e.course_code,
            name: e.course_name,
          });
        }
      }
      setCourses(
        Array.from(courseMap.values()).sort((a, b) => a.code.localeCompare(b.code))
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : t("notesPage.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter((n) => {
      if (courseFilter === "__general__" && n.course_id) return false;
      if (
        courseFilter !== "__all__" &&
        courseFilter !== "__general__" &&
        n.course_id !== courseFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        (n.course_code ?? "").toLowerCase().includes(q)
      );
    });
  }, [notes, query, courseFilter]);

  const openCreate = () => {
    setEditingNote(null);
    setTitle("");
    setContent("");
    setCourseId("");
    setResourceUrl("");
    setFormError(null);
    setEditorOpen(true);
  };

  const openEdit = (note: StudentNoteItem) => {
    setEditingNote(note);
    setTitle(note.title);
    setContent(note.content);
    setCourseId(note.course_id ?? "");
    setResourceUrl(note.resource_url ?? "");
    setFormError(null);
    setEditorOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanContent = content.trim();
    const cleanUrl = resourceUrl.trim();

    if (!cleanTitle || !cleanContent) {
      setFormError(t("notesPage.validationRequired"));
      return;
    }
    if (
      cleanUrl &&
      !cleanUrl.startsWith("https://") &&
      !cleanUrl.startsWith("http://")
    ) {
      setFormError(t("notesPage.validationUrl"));
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        title: cleanTitle,
        content: cleanContent,
        course_id: courseId || null,
        resource_url: cleanUrl || null,
      };
      if (editingNote) {
        const updated = await api.put<StudentNoteItem>(
          `/api/notes/${editingNote.id}`,
          payload
        );
        setNotes((prev) =>
          [updated, ...prev.filter((n) => n.id !== updated.id)]
        );
        showToast(t("notesPage.updatedSuccess"), "success");
      } else {
        const created = await api.post<StudentNoteItem>("/api/notes", payload);
        setNotes((prev) => [created, ...prev]);
        showToast(t("notesPage.createdSuccess"), "success");
      }
      setEditorOpen(false);
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.detail : t("notesPage.saveError")
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (note: StudentNoteItem) => {
    if (!window.confirm(t("notesPage.confirmDelete", { title: note.title }))) {
      return;
    }
    try {
      await api.delete(`/api/notes/${note.id}`);
      setNotes((prev) => prev.filter((n) => n.id !== note.id));
      showToast(t("notesPage.deletedSuccess"), "success");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : t("notesPage.deleteError"),
        "error"
      );
    }
  };

  return (
    <AppShell title={t("routes.notes.title")}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#5B5E7A]">{t("routes.notes.subtitle")}</p>
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            <span>{t("notesPage.newNote")}</span>
          </Button>
        </div>

        {/* Search & Subject Filters */}
        <div className="space-y-3">
          <div className="relative">
            <label htmlFor="notes-search" className="sr-only">
              {t("notesPage.searchLabel")}
            </label>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6E8A]" />
            <input
              id="notes-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("notesPage.searchPlaceholder")}
              className="w-full rounded-xl border border-[#E4E2F5] bg-white py-2.5 pl-10 pr-4 text-sm text-[#202344] placeholder:text-[#6B6E8A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5146E5]"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCourseFilter("__all__")}
              aria-pressed={courseFilter === "__all__"}
              className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer ${
                courseFilter === "__all__"
                  ? "border-[#5146E5] bg-[#5146E5] text-white shadow-[0_4px_14px_rgba(81,70,229,0.25)]"
                  : "border-[#E4E2F5] bg-white text-[#202344] hover:bg-[#F4F2FF]"
              }`}
            >
              {t("notesPage.allSubjects")}
            </button>
            <button
              type="button"
              onClick={() => setCourseFilter("__general__")}
              aria-pressed={courseFilter === "__general__"}
              className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer ${
                courseFilter === "__general__"
                  ? "border-[#5146E5] bg-[#5146E5] text-white shadow-[0_4px_14px_rgba(81,70,229,0.25)]"
                  : "border-[#E4E2F5] bg-white text-[#202344] hover:bg-[#F4F2FF]"
              }`}
            >
              {t("notesPage.generalSubject")}
            </button>
            {courses.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCourseFilter(c.id)}
                aria-pressed={courseFilter === c.id}
                className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer ${
                  courseFilter === c.id
                    ? "border-[#5146E5] bg-[#5146E5] text-white shadow-[0_4px_14px_rgba(81,70,229,0.25)]"
                    : "border-[#E4E2F5] bg-white text-[#202344] hover:bg-[#F4F2FF]"
                }`}
              >
                {c.code}
              </button>
            ))}
          </div>
        </div>

        {loading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[1, 2, 3, 4].map((n) => (
              <Card key={n} className="h-36 animate-pulse bg-[#F1F0FA]">
                <div className="h-full w-full" />
              </Card>
            ))}
          </div>
        )}

        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#EF4444]/40 bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
            <Button variant="ghost" onClick={() => void loadData()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {!loading && !error && filtered.length === 0 && (
          <EmptyState
            icon={<NotebookPen className="h-5 w-5" />}
            title={t("notesPage.emptyTitle")}
            description={t("notesPage.emptyDescription")}
          />
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {filtered.map((note) => (
              <Card key={note.id} className="flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge tone={note.course_code ? "amber" : "neutral"}>
                      {note.course_code
                        ? `${note.course_code} · ${note.course_name ?? ""}`
                        : t("notesPage.generalSubject")}
                    </Badge>
                    <span className="text-[11px] text-[#8A8DA8]">
                      {formatDateTime(note.updated_at)}
                    </span>
                  </div>
                  <h2 className="text-base font-semibold text-[#202344]">
                    {note.title}
                  </h2>
                  <p className="whitespace-pre-line text-sm text-[#5B5E7A] break-words">
                    {note.content}
                  </p>
                  {isSafeHttpUrl(note.resource_url) && (
                    <a
                      href={note.resource_url!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#202344] underline break-all"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#5146E5]" />
                      <span>{note.resource_url}</span>
                    </a>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 border-t border-[#E4E2F5] pt-3">
                  <Button
                    variant="ghost"
                    className="min-h-9 px-3 py-1.5 text-xs"
                    onClick={() => openEdit(note)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>{t("notesPage.editBtn")}</span>
                  </Button>
                  <Button
                    variant="danger"
                    className="min-h-9 px-3 py-1.5 text-xs"
                    onClick={() => void handleDelete(note)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t("notesPage.deleteBtn")}</span>
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {editorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="note-editor-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#F1F0FA]0 p-4"
        >
          <Card className="max-h-[90vh] w-full max-w-lg overflow-y-auto p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 border-b border-[#E4E2F5] pb-3">
              <h2
                id="note-editor-title"
                className="text-lg font-semibold text-[#202344]"
              >
                {editingNote
                  ? t("notesPage.editTitle")
                  : t("notesPage.createTitle")}
              </h2>
              <button
                type="button"
                aria-label={t("common.close")}
                onClick={() => setEditorOpen(false)}
                className="rounded-lg p-1 text-[#202344] hover:bg-[#F4F2FF] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <Input
                label={t("notesPage.titleLabel")}
                required
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("notesPage.titlePlaceholder")}
              />

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="note-course"
                  className="text-sm font-medium text-[#202344]"
                >
                  {t("notesPage.subjectLabel")}
                </label>
                <select
                  id="note-course"
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                  className="rounded-xl border border-[#E4E2F5] bg-white px-3 py-2.5 text-sm text-[#202344] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5146E5]"
                >
                  <option value="">{t("notesPage.generalSubject")}</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="note-content"
                  className="text-sm font-medium text-[#202344]"
                >
                  {t("notesPage.contentLabel")}
                </label>
                <textarea
                  id="note-content"
                  required
                  rows={5}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder={t("notesPage.contentPlaceholder")}
                  className="rounded-xl border border-[#E4E2F5] bg-white px-3 py-2.5 text-sm text-[#202344] placeholder:text-[#6B6E8A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5146E5]"
                />
              </div>

              <Input
                label={t("notesPage.linkLabel")}
                type="url"
                value={resourceUrl}
                onChange={(e) => setResourceUrl(e.target.value)}
                placeholder="https://..."
              />

              {formError && (
                <p
                  role="alert"
                  className="rounded-xl border border-[#EF4444]/40 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]"
                >
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" onClick={() => setEditorOpen(false)}>
                  {t("common.close")}
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? <Spinner size="sm" /> : null}
                  <span>{t("notesPage.saveBtn")}</span>
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
