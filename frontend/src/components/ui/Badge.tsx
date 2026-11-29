import { statusLabel } from "../../lib/books";

const tone: Record<string, string> = {
  completed: "bg-accent text-on-accent border-transparent",
  reading: "border-accent text-accent-text",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${tone[status] ?? "border-line-strong text-muted"}`}>
      {statusLabel(status)}
    </span>
  );
}
