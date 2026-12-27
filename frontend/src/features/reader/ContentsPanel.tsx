import { useMemo, useState } from "react";
import { ChevronRight, ListTree, X } from "lucide-react";
import { currentEntry, type OutlineItem } from "../../lib/outline";

function contains(item: OutlineItem, target: OutlineItem | null): boolean {
  return !!target && (item === target || item.items.some((c) => contains(c, target)));
}

function Row({ item, depth, active, onGo, closed, toggle }: {
  item: OutlineItem; depth: number; active: OutlineItem | null; onGo: (page: number) => void;
  closed: Set<OutlineItem>; toggle: (i: OutlineItem) => void;
}) {
  const hasKids = item.items.length > 0;
  // Open by default only along the path to where you are; a click flips that for one entry.
  const open = hasKids && (closed.has(item) ? !contains(item, active) : contains(item, active));
  const here = item === active;
  return (
    <li>
      <div className={`flex items-center rounded-lg ${here ? "bg-[#6d3df0]/35" : "hover:bg-white/[0.07]"}`} style={{ paddingLeft: depth * 12 }}>
        {hasKids ? (
          <button className="scene-btn !min-h-9 !min-w-7" aria-label={`${open ? "Collapse" : "Expand"} ${item.title}`} aria-expanded={open} onClick={() => toggle(item)}>
            <ChevronRight aria-hidden size={14} className={`transition-transform ${open ? "rotate-90" : ""}`} />
          </button>
        ) : <span className="w-7 shrink-0" />}
        <button
          disabled={item.page === null} onClick={() => item.page !== null && onGo(item.page)} aria-current={here ? "location" : undefined}
          className="flex min-h-9 min-w-0 flex-1 items-baseline gap-2 py-1 pr-2 text-left text-sm disabled:opacity-60"
        >
          <span className={`min-w-0 flex-1 ${here ? "font-semibold" : ""}`}>{item.title}</span>
          {item.page !== null && <span className="scene-muted shrink-0 text-xs tabular-nums">{item.page}</span>}
        </button>
      </div>
      {open && <ul>{item.items.map((c, i) => <Row key={i} item={c} depth={depth + 1} active={active} onGo={onGo} closed={closed} toggle={toggle} />)}</ul>}
    </li>
  );
}

/** The book's contents, as a tree. The part you are reading is highlighted; the rest can be folded away. */
export function ContentsPanel({ outline, loading, page, onGo, onClose }: {
  outline: OutlineItem[] | null; loading: boolean; page: number; onGo: (page: number) => void; onClose?: () => void;
}) {
  const active = useMemo(() => (outline ? currentEntry(outline, page) : null), [outline, page]);
  // Entries the reader flipped by hand; everything else follows "open the branch you are in".
  const [closed, setClosed] = useState<Set<OutlineItem>>(new Set());
  const toggle = (i: OutlineItem) => setClosed((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  return (
    <section aria-label="Contents" className="scene-card flex h-full min-h-0 flex-col rounded-2xl p-4">
      <div className="mb-3 flex items-center gap-2">
        <ListTree aria-hidden size={18} className="text-[#cbbcff]" />
        <h2 className="flex-1 text-base font-semibold">Contents</h2>
        {onClose && <button className="scene-btn !min-h-8 !min-w-8" aria-label="Hide contents" onClick={onClose}><X aria-hidden size={16} /></button>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {loading ? <p className="scene-muted text-sm">Reading the contents…</p>
          : !outline || outline.length === 0 ? <p className="scene-muted text-sm">This PDF has no built-in contents. You can still jump with the page box below.</p>
          : <ul>{outline.map((it, i) => <Row key={i} item={it} depth={0} active={active} onGo={onGo} closed={closed} toggle={toggle} />)}</ul>}
      </div>
    </section>
  );
}
