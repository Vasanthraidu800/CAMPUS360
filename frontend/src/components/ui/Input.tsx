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
  const errorId = `${inputId}-error`;

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
      >
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : props["aria-describedby"]}
        className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-[#0B1F3A] placeholder:text-[#64748B] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/25 focus-visible:border-[#1D4ED8] ${
          error
            ? "border-[#DC2626] focus-visible:ring-[#DC2626]/20"
            : "border-[#CBD5E1] hover:border-[#94A3B8]"
        } ${className}`}
        {...props}
      />
      {error && (
        <p id={errorId} role="alert" className="text-xs font-medium text-[#DC2626]">
          {error}
        </p>
      )}
    </div>
  );
}
