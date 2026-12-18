import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "amber" | "navy" | "danger" | "success";

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-[#F1EFEA] text-[#0B1F3A] border-[#0B1F3A]/10",
  amber: "bg-[#FEF3C7] text-[#78350F] border-[#F59E0B]/40",
  navy: "bg-[#0B1F3A] text-white border-[#0B1F3A]",
  danger: "bg-[#FEE2E2] text-[#991B1B] border-[#EF4444]/30",
  success: "bg-[#DCFCE7] text-[#166534] border-[#22C55E]/30",
};

export function Badge({
  tone = "neutral",
  children,
  className = "",
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
