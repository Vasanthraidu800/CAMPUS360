import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

const LANG_LOCALE_MAP: Record<string, string> = {
  en: "en-IN",
  te: "te-IN",
  hi: "hi-IN",
};

export function useSpeech() {
  const { i18n } = useTranslation();
  const [speaking, setSpeaking] = useState(false);

  const supported =
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof SpeechSynthesisUtterance !== "undefined";

  const stop = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.cancel();
    setSpeaking(false);
  }, [supported]);

  useEffect(() => {
    return () => {
      if (supported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [supported]);

  const speak = useCallback(
    (text: string) => {
      if (!supported || !text.trim()) return;
      window.speechSynthesis.cancel();

      const targetLang = LANG_LOCALE_MAP[i18n.language] ?? "en-IN";
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = targetLang;

      const voices = window.speechSynthesis.getVoices();
      const prefix = targetLang.split("-")[0].toLowerCase();
      const matched =
        voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ??
        voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
      if (matched) {
        utterance.voice = matched;
      }

      utterance.onstart = () => setSpeaking(true);
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = () => setSpeaking(false);

      setSpeaking(true);
      window.speechSynthesis.speak(utterance);
    },
    [i18n.language, supported]
  );

  return { supported, speaking, speak, stop };
}
