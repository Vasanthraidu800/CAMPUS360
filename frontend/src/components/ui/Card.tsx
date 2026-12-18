import type { HTMLAttributes, ReactNode } from "react";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function Card({ children, className = "", ...props }: CardProps) {
  return (
    <div
      className={`rounded-2xl border border-[#0B1F3A]/10 bg-white p-5 shadow-xs ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
