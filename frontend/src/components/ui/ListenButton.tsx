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
      className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#0B1F3A]/15 bg-[#F8F7F4] px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] transition-colors hover:border-[#F59E0B] hover:bg-[#FEF3C7]/40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] ${className}`}
    >
      {speaking ? (
        <>
          <Square className="h-3.5 w-3.5 fill-current text-[#B91C1C]" />
          <span>{t("tts.stop")}</span>
        </>
      ) : (
        <>
          <Volume2 className="h-3.5 w-3.5 text-[#0B1F3A]" />
          <span>{t("tts.listen")}</span>
        </>
      )}
    </button>
  );
}
