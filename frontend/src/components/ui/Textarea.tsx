import { useId, type TextareaHTMLAttributes } from "react";

export function Textarea({ label, className = "", ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
      <textarea id={id} rows={5} className="w-full rounded-control border border-line-strong bg-surface p-3 text-sm text-fg" {...props} />
    </div>
  );
}
