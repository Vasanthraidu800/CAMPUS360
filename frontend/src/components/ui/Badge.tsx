import type { ReactNode } from "react";

export type BadgeTone =
  | "neutral"
  | "amber"
  | "navy"
  | "danger"
  | "success"
  | "info"
  | "lavender"
  | "orange";

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]",
  amber: "bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]",
  navy: "bg-[#E8EEF6] text-[#0B1F3A] border-[#CBD5E1]",
  lavender: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
  info: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
  orange: "bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]",
  danger: "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]",
  success: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]",
};

export function Badge({
  tone = "neutral",
  children,
  className = "",
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.01em] ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
