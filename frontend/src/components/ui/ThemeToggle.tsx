import { Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useTheme } from "../../context/ThemeContext";

export function ThemeToggle({ className = "" }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const { t } = useTranslation();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={t("theme.toggle", { mode: t(`theme.${next}`) })}
      aria-pressed={theme === "light"}
      className={`inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center border border-(--line) bg-(--bg) text-(--ink) transition-colors hover:bg-(--tint) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) ${className}`}
      style={{ borderRadius: 2 }}
    >
      {theme === "dark" ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
