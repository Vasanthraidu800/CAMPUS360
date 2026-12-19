import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "amber" | "navy" | "danger" | "success" | "info" | "lavender";

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-[#F1F0FA] text-[#5B5E7A] border-[#E4E2F5]",
  amber: "bg-[#FDF0D5] text-[#9A6700] border-[#F5D98B]/60",
  navy: "bg-[#ECE9FF] text-[#5146E5] border-[#D6D0FF]",
  lavender: "bg-[#ECE9FF] text-[#5146E5] border-[#D6D0FF]",
  info: "bg-[#DDEAFE] text-[#1D4ED8] border-[#B9D4FE]",
  danger: "bg-[#FDE3EC] text-[#B03060] border-[#F7B8D0]/70",
  success: "bg-[#D9F5E5] text-[#137A4A] border-[#A7E8C3]/70",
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
