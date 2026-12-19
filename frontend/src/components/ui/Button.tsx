import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "ghost" | "danger";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-(--btn-bg) text-(--btn-ink) hover:bg-(--btn-hover) border border-(--btn-bg) hover:border-(--btn-hover)",
  ghost:
    "bg-transparent text-(--ink) hover:bg-(--tint) border border-(--line-strong) hover:border-(--accent)",
  danger:
    "bg-[#B91C1C] text-white hover:bg-[#991B1B] border border-[#B91C1C]",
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
      className={`inline-flex cursor-pointer items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold tracking-tight transition-[background-color,border-color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) focus-visible:ring-offset-2 focus-visible:ring-offset-(--bg) ${VARIANT_CLASSES[variant]} ${className}`}
      style={{ borderRadius: 2 }}
      {...props}
    >
      {children}
    </button>
  );
}
