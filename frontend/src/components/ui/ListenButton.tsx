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
      className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#E4E2F5] bg-[#F7F7FC] px-3 py-1.5 text-xs font-semibold text-[#202344] transition-colors hover:border-[#C9C3FF] hover:bg-[#FEF3C7]/40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5146E5] ${className}`}
    >
      {speaking ? (
        <>
          <Square className="h-3.5 w-3.5 fill-current text-[#B91C1C]" />
          <span>{t("tts.stop")}</span>
        </>
      ) : (
        <>
          <Volume2 className="h-3.5 w-3.5 text-[#202344]" />
          <span>{t("tts.listen")}</span>
        </>
      )}
    </button>
  );
}
