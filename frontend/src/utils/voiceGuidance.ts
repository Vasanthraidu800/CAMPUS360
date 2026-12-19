const LANG_BCP47: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  te: "te-IN",
};

/**
 * Turn-by-turn SpeechSynthesis controller with deduplication, priority interruption,
 * language selection, and clean cancellation on exit.
 */
export class VoiceGuidanceController {
  private announcedKeys = new Set<string>();
  private muted = false;

  get isSupported(): boolean {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
    if (mute) this.cancel();
  }

  reset(): void {
    this.announcedKeys.clear();
    this.cancel();
  }

  cancel(): void {
    if (!this.isSupported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }

  announce(
    dedupeKey: string,
    text: string,
    lang: string = "en",
    urgent = false
  ): boolean {
    if (this.muted || !this.isSupported) return false;
    const clean = text.trim();
    if (!clean) return false;
    if (this.announcedKeys.has(dedupeKey)) return false;

    try {
      const synth = window.speechSynthesis;
      if (synth.speaking && !urgent) {
        return false;
      }
      if (urgent) {
        synth.cancel();
      }
      const utterance = new SpeechSynthesisUtterance(clean);
      const targetTag = LANG_BCP47[lang] ?? "en-US";
      utterance.lang = targetTag;
      utterance.rate = 0.98;
      utterance.pitch = 1.0;

      const voices = synth.getVoices();
      const exact = voices.find((v) => v.lang.toLowerCase() === targetTag.toLowerCase());
      const prefix = voices.find((v) =>
        v.lang.toLowerCase().startsWith(targetTag.slice(0, 2).toLowerCase())
      );
      if (exact || prefix) {
        utterance.voice = exact ?? prefix ?? null;
      }

      this.announcedKeys.add(dedupeKey);
      synth.speak(utterance);
      return true;
    } catch {
      return false;
    }
  }
}

export function formatStepVoicePrompt(
  instruction: string,
  distanceMeters: number,
  isApproach: boolean
): string {
  const rounded = Math.max(5, Math.round(distanceMeters / 5) * 5);
  const clean = instruction.replace(/<[^>]+>/g, "").trim();
  if (!clean) return "";
  if (isApproach) {
    return `In ${rounded} meters, ${clean.charAt(0).toLowerCase()}${clean.slice(1)}`;
  }
  return rounded >= 15 ? `${clean}. Continue for ${rounded} meters.` : clean;
}
