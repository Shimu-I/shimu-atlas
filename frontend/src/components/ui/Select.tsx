import { useId, type SelectHTMLAttributes } from "react";

export function Select({
  label, hideLabel, className = "", children, ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; hideLabel?: boolean }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "mb-1.5 block text-sm font-medium"}>{label}</label>
      <select id={id} className="min-h-10 w-full rounded-control border border-line-strong bg-surface px-2.5 text-sm text-fg" {...props}>
        {children}
      </select>
    </div>
  );
}
