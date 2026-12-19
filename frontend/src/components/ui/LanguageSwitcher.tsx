import { useTranslation } from "react-i18next";
import { setAppLanguage, type SupportedLang } from "../../i18n";

const LANGUAGES: { code: SupportedLang; key: string }[] = [
  { code: "en", key: "lang.en" },
  { code: "te", key: "lang.te" },
  { code: "hi", key: "lang.hi" },
];

interface LanguageSwitcherProps {
  variant?: "light" | "dark";
}

export function LanguageSwitcher({ variant = "light" }: LanguageSwitcherProps) {
  const { t, i18n } = useTranslation();
  const current = (i18n.language as SupportedLang) || "en";

  return (
    <div
      role="group"
      aria-label={t("lang.label")}
      className="inline-flex items-center border border-(--line) bg-(--bg) p-0.5"
      style={{ borderRadius: 2 }}
      data-variant={variant}
    >
      {LANGUAGES.map((lang) => {
        const active = current === lang.code;
        return (
          <button
            key={lang.code}
            type="button"
            onClick={() => setAppLanguage(lang.code)}
            aria-pressed={active}
            className={`cursor-pointer px-2.5 py-1 font-mono text-[11px] tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) ${
              active
                ? "bg-(--btn-bg) font-semibold text-(--btn-ink)"
                : "text-(--muted) hover:text-(--ink)"
            }`}
            style={{ borderRadius: 1 }}
          >
            {t(lang.key)}
          </button>
        );
      })}
    </div>
  );
}
