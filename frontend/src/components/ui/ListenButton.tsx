import { Square, Volume2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useSpeech } from "../../hooks/useSpeech";

interface ListenButtonProps {
  text: string;
  className?: string;
}

export function ListenButton({ text, className = "" }: ListenButtonProps) {
  const { t } = useTranslation();
  const { supported, speaking, speak, stop } = useSpeech();

  if (!supported || !text.trim()) return null;

  return (
    <button
      type="button"
      onClick={() => (speaking ? stop() : speak(text))}
      aria-label={speaking ? t("tts.stop") : t("tts.listen")}
      className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-(--line) bg-(--bg) px-3 py-1.5 text-xs font-semibold text-(--ink) transition-colors hover:border-(--accent) hover:bg-(--accent-soft)/40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) ${className}`}
    >
      {speaking ? (
        <>
          <Square className="h-3.5 w-3.5 fill-current text-(--danger-text)" />
          <span>{t("tts.stop")}</span>
        </>
      ) : (
        <>
          <Volume2 className="h-3.5 w-3.5 text-(--ink)" />
          <span>{t("tts.listen")}</span>
        </>
      )}
    </button>
  );
}
