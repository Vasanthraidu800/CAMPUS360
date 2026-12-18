import { useTranslation } from "react-i18next";

interface SpinnerProps {
  size?: "sm" | "md" | "lg";
  label?: string;
}

const SIZE_CLASSES = {
  sm: "h-4 w-4 border-2",
  md: "h-6 w-6 border-2",
  lg: "h-9 w-9 border-3",
};

export function Spinner({ size = "md", label }: SpinnerProps) {
  const { t } = useTranslation();
  return (
    <span
      role="status"
      aria-label={label ?? t("common.loading")}
      className={`inline-block animate-spin rounded-full border-[#0B1F3A]/20 border-t-[#F59E0B] ${SIZE_CLASSES[size]}`}
    />
  );
}
