import type { HTMLAttributes, ReactNode } from "react";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function Card({ children, className = "", ...props }: CardProps) {
  return (
    <div
      className={`rounded-[18px] border border-[#E4E2F5] bg-white p-5 shadow-[0_1px_3px_rgba(32,35,68,0.05)] ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
