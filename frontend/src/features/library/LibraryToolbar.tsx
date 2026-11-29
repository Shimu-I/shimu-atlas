import { LayoutGrid, List, Search } from "lucide-react";
import { STATUSES, type CategoryCount } from "../../lib/books";
import { Select } from "../../components/ui/Select";

export type View = "grid" | "list";

export interface ToolbarProps {
  q: string; onQ: (v: string) => void;
  status: string; onStatus: (v: string) => void;
  category: string; onCategory: (v: string) => void;
  sort: string; order: string; onSort: (sort: string, order: string) => void;
  categories: CategoryCount[];
  view: View; onView: (v: View) => void;
}

const SORTS = [
  { v: "title:asc", label: "Title A–Z" },
  { v: "title:desc", label: "Title Z–A" },
  { v: "added:desc", label: "Recently added" },
  { v: "updated:desc", label: "Recently updated" },
  { v: "rating:desc", label: "Highest rated" },
];

export function LibraryToolbar(p: ToolbarProps) {
  const viewBtn = (v: View, label: string, Icon: typeof List) => (
    <button
      aria-label={label}
      aria-pressed={p.view === v}
      onClick={() => p.onView(v)}
      className={`flex size-10 items-center justify-center rounded-control ${p.view === v ? "bg-accent text-on-accent" : "text-fg hover:bg-surface-2"}`}
    >
      <Icon size={18} />
    </button>
  );
  return (
    <div role="search" className="mb-6 flex flex-wrap items-end gap-3">
      <div className="relative min-w-56 flex-1">
        <label htmlFor="lib-search" className="sr-only">Search title or author</label>
        <Search aria-hidden size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input
          id="lib-search" type="search" placeholder="Search title or author…" value={p.q}
          onChange={(e) => p.onQ(e.target.value)}
          className="min-h-10 w-full rounded-control border border-line-strong bg-surface pl-9 pr-3 text-sm text-fg placeholder:text-muted"
        />
      </div>
      <Select label="Reading status" hideLabel value={p.status} onChange={(e) => p.onStatus(e.target.value)}>
        <option value="">All statuses</option>
        {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </Select>
      <Select label="Category" hideLabel value={p.category} onChange={(e) => p.onCategory(e.target.value)}>
        <option value="">All categories</option>
        {p.categories.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.count})</option>)}
      </Select>
      <Select label="Sort by" hideLabel value={`${p.sort}:${p.order}`}
        onChange={(e) => { const [s, o] = e.target.value.split(":"); p.onSort(s, o); }}>
        {SORTS.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
      </Select>
      <div role="group" aria-label="View" className="flex rounded-control border border-line-strong bg-surface p-0.5">
        {viewBtn("grid", "Grid view", LayoutGrid)}
        {viewBtn("list", "List view", List)}
      </div>
    </div>
  );
}
