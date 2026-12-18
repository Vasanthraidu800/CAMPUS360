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
    <Card className="flex flex-col items-center justify-center py-10 text-center">
      {icon && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#F8F7F4] text-[#0B1F3A]">
          {icon}
        </div>
      )}
      <h3 className="text-base font-semibold text-[#0B1F3A]">
        {title ?? t("common.emptyTitle")}
      </h3>
      <p className="mt-1 max-w-md text-sm text-[#334155]">
        {description ?? t("common.emptyDescription")}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}
