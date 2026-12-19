import { useTranslation } from "react-i18next";

interface SpinnerProps {
  size?: "sm" | "md" | "lg";
  label?: string;
}

const SIZE_CLASSES = {
  sm: "h-4 w-4 border-2",
  md: "h-6 w-6 border-2",
  lg: "h-9 w-9 border-[3px]",
};

export function Spinner({ size = "md", label }: SpinnerProps) {
  const { t } = useTranslation();
  return (
    <span
      role="status"
      aria-label={label ?? t("common.loading")}
      className={`inline-block animate-spin rounded-full border-[#CBD5E1] border-t-[#1D4ED8] ${SIZE_CLASSES[size]}`}
    />
  );
}
