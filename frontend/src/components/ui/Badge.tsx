import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "amber" | "navy" | "danger" | "success";

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-(--tint-2) text-(--ink) border-(--line)",
  amber: "bg-(--accent-soft) text-(--ink) border-(--line-strong)",
  navy: "bg-(--solid) text-(--on-solid) border-(--solid)",
  danger: "bg-[color-mix(in_srgb,#B91C1C_18%,transparent)] text-(--danger-text) border-[#EF4444]/30",
  success: "bg-[color-mix(in_srgb,#16A34A_18%,transparent)] text-(--success-text) border-[#22C55E]/30",
};

export function Badge({
  tone = "neutral",
  children,
  className = "",
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center border px-2 py-0.5 font-mono text-[11px] font-medium tracking-wide ${TONE_CLASSES[tone]} ${className}`}
      style={{ borderRadius: 2 }}
    >
      {children}
    </span>
  );
}
