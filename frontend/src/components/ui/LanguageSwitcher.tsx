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

  const wrapperCls =
    variant === "dark"
      ? "border-white/20 bg-white/10"
      : "border-[#0B1F3A]/15 bg-[#F8F7F4]";

  return (
    <div
      role="group"
      aria-label={t("lang.label")}
      className={`inline-flex items-center rounded-xl border p-0.5 ${wrapperCls}`}
    >
      {LANGUAGES.map((lang) => {
        const active = current === lang.code;
        const btnCls = active
          ? "bg-[#F59E0B] text-[#0B1F3A] font-semibold"
          : variant === "dark"
            ? "text-white/85 hover:text-white"
            : "text-[#0B1F3A] hover:bg-[#0B1F3A]/5";

        return (
          <button
            key={lang.code}
            type="button"
            onClick={() => setAppLanguage(lang.code)}
            aria-pressed={active}
            className={`rounded-lg px-2.5 py-1 text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] ${btnCls}`}
          >
            {t(lang.key)}
          </button>
        );
      })}
    </div>
  );
}
