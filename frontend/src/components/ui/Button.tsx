import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "ghost" | "danger" | "gold" | "secondary";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[#1D4ED8] text-white hover:bg-[#1E40AF] border border-[#1D4ED8] shadow-[0_4px_14px_rgba(29,78,216,0.22)] hover:shadow-[0_6px_18px_rgba(29,78,216,0.3)]",
  secondary:
    "bg-[#0B1F3A] text-white hover:bg-[#102A52] border border-[#0B1F3A] shadow-xs",
  gold:
    "bg-[#F5B700] text-[#0B1F3A] hover:bg-[#E0A800] border border-[#F5B700] shadow-xs",
  ghost:
    "bg-white text-[#0B1F3A] hover:bg-[#F8FAFC] hover:border-[#CBD5E1] border border-[#E2E8F0] shadow-[0_1px_2px_rgba(11,31,58,0.03)]",
  danger:
    "bg-[#DC2626] text-white hover:bg-[#B91C1C] border border-[#DC2626] shadow-xs",
};

export function Button({
  variant = "primary",
  className = "",
  type = "button",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-150 cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 ${VARIANT_CLASSES[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
