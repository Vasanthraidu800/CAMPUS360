import type { HTMLAttributes, ReactNode } from "react";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function Card({ children, className = "", ...props }: CardProps) {
  return (
    <div
      className={`rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_3px_rgba(11,31,58,0.04),0_6px_16px_rgba(11,31,58,0.02)] transition-colors ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
