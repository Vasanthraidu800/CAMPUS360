import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "./Card";

interface EmptyStateProps {
  icon?: ReactNode;
  title?: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: EmptyStateProps) {
  const { t } = useTranslation();

  return (
    <Card className="flex flex-col items-center justify-center border-dashed border-[#CBD5E1] bg-[#F8FAFC]/80 py-12 text-center">
      {icon && (
        <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#1D4ED8] ring-4 ring-[#EFF6FF]/60">
          {icon}
        </div>
      )}
      <h3 className="text-base font-semibold text-[#0B1F3A]">
        {title ?? t("common.emptyTitle")}
      </h3>
      <p className="mt-1.5 max-w-md text-sm text-[#64748B]">
        {description ?? t("common.emptyDescription")}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </Card>
  );
}
