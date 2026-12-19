import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Bot,
  CheckSquare,
  Compass,
  Globe,
  Sparkles,
  X,
} from "lucide-react";

import { Button, Card } from "./ui";

const TOUR_STEPS = [
  { key: "welcome", icon: Sparkles },
  { key: "askAi", icon: Bot },
  { key: "navigate", icon: Compass },
  { key: "attendance", icon: CheckSquare },
  { key: "languageTts", icon: Globe },
] as const;

interface OnboardingTourProps {
  open: boolean;
  onClose: () => void;
}

export function OnboardingTour({ open, onClose }: OnboardingTourProps) {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const current = TOUR_STEPS[step];
  const Icon = current.icon;
  const isFirst = step === 0;
  const isLast = step === TOUR_STEPS.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-tour-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-(--solid)/60 p-4"
    >
      <Card className="w-full max-w-md space-y-5 p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-(--solid) text-(--accent)">
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-(--muted)">
                {t("tour.stepCounter", {
                  current: step + 1,
                  total: TOUR_STEPS.length,
                })}
              </p>
              <h2
                id="onboarding-tour-title"
                className="text-lg font-bold text-(--ink)"
              >
                {t(`tour.steps.${current.key}.title`)}
              </h2>
            </div>
          </div>
          <button
            type="button"
            aria-label={t("tour.skip")}
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-(--ink) hover:bg-(--tint) cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="text-sm leading-relaxed text-(--ink-2)">
          {t(`tour.steps.${current.key}.body`)}
        </p>

        {/* Progress Dots */}
        <div
          className="flex items-center justify-center gap-2"
          aria-hidden="true"
        >
          {TOUR_STEPS.map((s, idx) => (
            <span
              key={s.key}
              className={`h-2 rounded-full transition-all ${
                idx === step ? "w-6 bg-(--accent)" : "w-2 bg-(--solid)/20"
              }`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <Button
            variant="ghost"
            onClick={onClose}
            className="min-h-10 px-3 text-xs"
          >
            {t("tour.skip")}
          </Button>
          <div className="flex items-center gap-2">
            {!isFirst && (
              <Button
                variant="ghost"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="min-h-10 px-3.5 text-xs"
              >
                {t("tour.back")}
              </Button>
            )}
            <Button
              onClick={() => {
                if (isLast) onClose();
                else setStep((s) => Math.min(TOUR_STEPS.length - 1, s + 1));
              }}
              className="min-h-10 px-4 text-xs"
            >
              {isLast ? t("tour.finish") : t("tour.next")}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
