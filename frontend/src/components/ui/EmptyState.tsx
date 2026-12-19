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
    <Card className="flex flex-col items-start justify-center px-6 py-10">
      {icon && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-(--bg) text-(--ink)">
          {icon}
        </div>
      )}
      <h3 className="text-base font-semibold text-(--ink)">
        {title ?? t("common.emptyTitle")}
      </h3>
      <p className="mt-1 max-w-md text-sm leading-relaxed text-(--ink-2)">
        {description ?? t("common.emptyDescription")}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}
