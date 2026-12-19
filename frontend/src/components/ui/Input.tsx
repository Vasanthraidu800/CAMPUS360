import { useId, type InputHTMLAttributes } from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | null;
}

export function Input({
  label,
  error,
  id,
  className = "",
  ...props
}: InputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="micro-label">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        className={`w-full border bg-(--bg) px-3.5 py-2.5 text-sm text-(--ink) placeholder:text-(--muted) transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) ${
          error
            ? "border-[#B91C1C]"
            : "border-(--line) hover:border-(--line-strong)"
        } ${className}`}
        style={{ borderRadius: 2 }}
        {...props}
      />
      {error && (
        <p role="alert" className="text-xs font-medium text-[#EF4444]">
          {error}
        </p>
      )}
    </div>
  );
}
