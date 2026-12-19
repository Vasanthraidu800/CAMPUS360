import { useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Bot,
  Building2,
  Compass,
  FileText,
  Send,
  Trash2,
  X,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import { Badge, Button, Card, ListenButton, Spinner, useToast } from "../components/ui";
import { api, ApiError } from "../services/api";
import type { AskResponse, DocumentDetail } from "../types/assistant";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  response?: AskResponse;
}

const SUGGESTION_KEYS = [
  "bonafide",
  "exams",
  "fees",
  "scholarship",
  "hostel",
  "attendance",
] as const;

export function AssistantPage() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const [docModalOpen, setDocModalOpen] = useState(false);
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [selectedDoc, setSelectedDoc] = useState<DocumentDetail | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);

  const scrollToBottom = () => {
    window.setTimeout(() => {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 40);
  };

  const askQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: question,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);
    scrollToBottom();

    try {
      const res = await api.post<AskResponse>("/api/assistant/ask", {
        question,
      });
      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        text: res.answer,
        response: res,
      };
      setMessages((prev) => [...prev, botMsg]);
      scrollToBottom();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.detail : t("assistant.askError");
      showToast(msg, "error");
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askQuestion(input);
  };

  const openDocumentModal = async (documentId: string) => {
    setDocModalOpen(true);
    setDocLoading(true);
    setDocError(null);
    setSelectedDoc(null);
    try {
      const doc = await api.get<DocumentDetail>(`/api/documents/${documentId}`);
      setSelectedDoc(doc);
    } catch (err) {
      setDocError(
        err instanceof ApiError ? err.detail : t("assistant.docError")
      );
    } finally {
      setDocLoading(false);
    }
  };

  return (
    <AppShell title={t("routes.assistant.title")}>
      <div className="flex min-h-[calc(100vh-10rem)] flex-col justify-between gap-4">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[#475569]">
              {t("routes.assistant.subtitle")}
            </p>
            {messages.length > 0 && (
              <Button
                variant="ghost"
                onClick={() => setMessages([])}
                className="px-3 py-1.5 text-xs"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t("assistant.clearChat")}</span>
              </Button>
            )}
          </div>

          {messages.length === 0 && (
            <Card className="p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] icon-tile-lavender">
                  <Bot className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[#0B1F3A]">
                    {t("assistant.welcomeTitle")}
                  </h2>
                  <p className="mt-1 text-sm text-[#475569]">
                    {t("assistant.welcomeSubtitle")}
                  </p>
                </div>
              </div>

              <div className="mt-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  {t("assistant.suggestedLabel")}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {SUGGESTION_KEYS.map((key) => {
                    const q = t(`assistant.suggestions.${key}`);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => void askQuestion(q)}
                        className="rounded-full border border-[#E2E8F0] bg-white px-3.5 py-2 text-left text-xs font-medium text-[#1D4ED8] transition-colors hover:border-[#93C5FD] hover:bg-[#EFF6FF] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                      >
                        {q}
                      </button>
                    );
                  })}
                </div>
              </div>
            </Card>
          )}

          {/* Chat Thread */}
          <div aria-live="polite" className="space-y-4">
            {messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] sm:max-w-xl rounded-[18px] rounded-br-md bg-[#EFF6FF] px-4 py-3 text-sm text-[#0B1F3A] shadow-[0_1px_3px_rgba(11,31,58,0.06)]">
                      {msg.text}
                    </div>
                  </div>
                );
              }

              const res = msg.response;
              const abstained = Boolean(res?.abstained);
              const pct = res ? Math.round(res.confidence * 100) : 0;

              return (
                <div key={msg.id} className="flex justify-start">
                  <Card
                    className={`w-full max-w-2xl p-4 sm:p-5 ${
                      abstained ? "border-[#F5D98B]/60 bg-[#FFFBEB]" : "bg-white"
                    }`}
                  >
                    {abstained && (
                      <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-[#78350F]">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" />
                        <span>{t("assistant.abstainedTitle")}</span>
                      </div>
                    )}

                    <p className="whitespace-pre-line text-sm leading-relaxed text-[#0B1F3A]">
                      {msg.text}
                    </p>

                    {res && (
                      <div className="mt-4 space-y-3 border-t border-[#E2E8F0] pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={abstained ? "amber" : "navy"}>
                              {t("assistant.confidence", { pct })}
                            </Badge>
                            <span className="text-xs text-[#64748B]">
                              {t("assistant.latency", { ms: res.latency_ms })}
                            </span>
                          </div>
                          <ListenButton text={msg.text} />
                        </div>

                        {res.citations.length > 0 && (
                          <div>
                            <p className="mb-1.5 text-xs font-semibold text-[#64748B]">
                              {t("assistant.citationsLabel")}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {res.citations.map((cit, idx) => (
                                <button
                                  key={`${cit.document_id}-${idx}`}
                                  type="button"
                                  onClick={() =>
                                    void openDocumentModal(cit.document_id)
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-full border border-[#D6D0FF] bg-[#EFF6FF] px-3 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                                >
                                  <FileText className="h-3.5 w-3.5 shrink-0 text-[#0B1F3A]" />
                                  <span className="truncate max-w-[220px]">
                                    {cit.title} · {cit.date}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {res.office && (
                          <div className="flex flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                                {t("assistant.officeLabel")}
                              </p>
                              <p className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-[#0B1F3A]">
                                <Building2 className="h-4 w-4 shrink-0 text-[#1D4ED8]" />
                                <span className="truncate">{res.office.name}</span>
                              </p>
                              <p className="text-xs text-[#475569]">
                                {res.office.building} · {res.office.floor} ·{" "}
                                {res.office.contact}
                              </p>
                            </div>
                            {res.navigate_to && (
                              <Button
                                type="button"
                                onClick={() =>
                                  navigate(
                                    `/navigation?destination=${encodeURIComponent(
                                      res.navigate_to!
                                    )}`
                                  )
                                }
                                className="shrink-0 px-3 py-2 text-xs"
                              >
                                <Compass className="h-3.5 w-3.5" />
                                <span>{t("assistant.navigateThere")}</span>
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </Card>
                </div>
              );
            })}

            {sending && (
              <div className="flex justify-start">
                <Card className="inline-flex items-center gap-2.5 px-4 py-3 text-sm text-[#475569]">
                  <Spinner size="sm" />
                  <span>{t("assistant.typing")}</span>
                </Card>
              </div>
            )}
            <div ref={endRef} />
          </div>
        </div>

        {/* Sticky Bottom Input */}
        <form
          onSubmit={handleSubmit}
          className="sticky bottom-14 md:bottom-2 z-10 flex items-center gap-2 rounded-full border border-[#E2E8F0] bg-white p-1.5 pl-3 shadow-[0_8px_30px_rgba(11,31,58,0.08)]"
        >
          <label htmlFor="assistant-question-input" className="sr-only">
            {t("assistant.inputLabel")}
          </label>
          <input
            id="assistant-question-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t("assistant.inputPlaceholder")}
            disabled={sending}
            className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-[#0B1F3A] placeholder:text-[#64748B] focus:outline-none"
          />
          <Button
            type="submit"
            disabled={sending || input.trim().length < 2}
            aria-label={t("assistant.send")}
            className="shrink-0 h-10 w-10 !rounded-full !px-0"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">{t("assistant.send")}</span>
          </Button>
        </form>
      </div>

      {/* Document Citation Modal */}
      {docModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="doc-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop p-4"
        >
          <Card className="max-h-[85vh] w-full max-w-lg overflow-y-auto p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3">
              <h2
                id="doc-modal-title"
                className="text-base font-semibold text-[#0B1F3A]"
              >
                {selectedDoc?.title ?? t("assistant.docModalTitle")}
              </h2>
              <button
                type="button"
                aria-label={t("common.close")}
                onClick={() => setDocModalOpen(false)}
                className="rounded-lg p-1 text-[#0B1F3A] hover:bg-[#EFF6FF] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {docLoading && (
              <div className="flex items-center gap-2.5 py-8 text-sm text-[#475569]">
                <Spinner size="sm" />
                <span>{t("assistant.docLoading")}</span>
              </div>
            )}

            {docError && (
              <p className="py-6 text-sm font-medium text-[#B91C1C]">
                {docError}
              </p>
            )}

            {selectedDoc && (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap gap-2 text-xs text-[#475569]">
                  <Badge tone="amber">{selectedDoc.category}</Badge>
                  <span>
                    {t("assistant.docSource")}: {selectedDoc.source}
                  </span>
                  <span>
                    {t("assistant.docDate")}: {selectedDoc.doc_date}
                  </span>
                </div>
                <p className="whitespace-pre-line text-sm leading-relaxed text-[#0B1F3A]">
                  {selectedDoc.content_text}
                </p>
              </div>
            )}
          </Card>
        </div>
      )}
    </AppShell>
  );
}
