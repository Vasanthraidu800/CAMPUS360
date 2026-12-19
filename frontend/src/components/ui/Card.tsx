import type { HTMLAttributes, ReactNode } from "react";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function Card({ children, className = "", ...props }: CardProps) {
  return (
    <div
      className={`border border-(--line) bg-(--surface) p-5 ${className}`}
      style={{ borderRadius: 2 }}
      {...props}
    >
      {children}
    </div>
  );
}
