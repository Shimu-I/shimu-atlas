import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BarChart3, NotebookPen, Plus, SlidersHorizontal } from "lucide-react";
import { api } from "../../lib/api";
import { noteHeading, type NotePage } from "../../lib/notes";
import { formatDuration, getReadingTime } from "../../lib/bookmarks";
import { PAPERS, PAPER_ORDER, type PaperTheme } from "../../lib/readerPrefs";
import { SceneCard } from "./ReaderChrome";

const shortDate = (iso: string) => {
  const d = new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

function YourNotes({ bookId, page, onClose }: { bookId: number; page: number; onClose?: () => void }) {
  const [notes, setNotes] = useState<NotePage["items"] | null>(null);
  useEffect(() => {
    let dead = false;
    api<NotePage>(`/api/notes?book_id=${bookId}`).then((r) => { if (!dead) setNotes(r.items.slice(0, 3)); }).catch(() => { if (!dead) setNotes([]); });
    return () => { dead = true; };
  }, [bookId]);
  return (
    <SceneCard title="Your Notes" icon={<NotebookPen aria-hidden size={18} />} onClose={onClose}>
      {notes === null ? <p className="scene-muted text-sm">Loading…</p> : notes.length === 0 ? (
        <p className="scene-muted text-sm">No notes for this book yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {notes.map((n) => (
            <li key={n.id}>
              <Link to={`/notes/${n.id}`} className="block rounded-xl bg-white/[0.06] px-3 py-2.5 hover:bg-white/10">
                <span className="line-clamp-2 text-sm font-medium">{noteHeading(n)}</span>
                <span className="scene-muted mt-1 block text-xs">{n.page ? `Page ${n.page} · ` : ""}{shortDate(n.updated_at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link to={`/notes/new?book=${bookId}&page=${page}`}
        className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white/[0.06] text-sm font-medium hover:bg-white/10">
        <Plus aria-hidden size={16} /> Add Note
      </Link>
    </SceneCard>
  );
}

function ReadingSettings({ paper, onPaper, focus, onFocus, onClose }: {
  paper: PaperTheme; onPaper: (p: PaperTheme) => void; focus: boolean; onFocus: (v: boolean) => void; onClose?: () => void;
}) {
  return (
    <SceneCard title="Reading Settings" icon={<SlidersHorizontal aria-hidden size={18} />} onClose={onClose}>
      <fieldset>
        <legend className="scene-muted mb-2 text-sm">Theme</legend>
        <div className="grid grid-cols-4 gap-2">
          {PAPER_ORDER.map((id) => (
            <button key={id} aria-pressed={paper === id} aria-label={`${PAPERS[id].label} page`} onClick={() => onPaper(id)}
              className={`flex flex-col items-center gap-1.5 rounded-xl p-1.5 text-xs ${paper === id ? "bg-white/10" : "hover:bg-white/5"}`}>
              <span className={`block h-10 w-full rounded-lg ${paper === id ? "ring-2 ring-[#9f86ff]" : "ring-1 ring-white/20"}`} style={{ background: PAPERS[id].swatch }} />
              {PAPERS[id].label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="mt-4 flex flex-col gap-3 opacity-60">
        {(["Font size", "Line spacing"] as const).map((label) => (
          <label key={label} className="flex items-center gap-3 text-sm">
            <span className="w-24 shrink-0">{label}</span>
            <input type="range" className="scene-range" disabled aria-label={`${label} (arrives with Reading mode)`} defaultValue={50} />
          </label>
        ))}
        <p className="scene-muted text-xs">Font size and line spacing arrive with Reading mode.</p>
      </div>
      <label className="mt-4 flex min-h-11 items-center justify-between gap-3 text-sm">
        <span>Focus mode</span>
        <input type="checkbox" role="switch" checked={focus} onChange={(e) => onFocus(e.target.checked)} className="relative h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-white/20 transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:transition-transform checked:bg-[#8b5cf6] checked:after:translate-x-5 focus-visible:outline-2 focus-visible:outline-[#b4a8ff]" />
      </label>
    </SceneCard>
  );
}

function Ring({ percent }: { percent: number }) {
  const r = 30; const c = 2 * Math.PI * r;
  return (
    <svg width="76" height="76" viewBox="0 0 76 76" role="img" aria-label={`${percent}% read`}>
      <circle cx="38" cy="38" r={r} fill="none" stroke="rgb(255 255 255 / 0.14)" strokeWidth="6" />
      <circle cx="38" cy="38" r={r} fill="none" stroke="#8b5cf6" strokeWidth="6" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - percent / 100)} transform="rotate(-90 38 38)" />
      <text x="38" y="43" textAnchor="middle" fontSize="16" fontWeight="600" fill="#f4efe6">{percent}%</text>
    </svg>
  );
}

function ReadingInsights({ bookId, page, total, bookmarks, percent, onClose }: {
  bookId: number; page: number; total: number; bookmarks: number; percent: number; onClose?: () => void;
}) {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    let dead = false;
    getReadingTime(bookId).then((r) => { if (!dead && typeof r?.total_seconds === "number") setSeconds(r.total_seconds); }).catch(() => undefined);
    return () => { dead = true; };
  }, [bookId, page]);
  return (
    <SceneCard title="Reading Insights" icon={<BarChart3 aria-hidden size={18} />} onClose={onClose}>
      <div className="flex items-center gap-4">
        <Ring percent={percent} />
        <dl className="grid flex-1 grid-cols-2 gap-2 text-center">
          <div><dd className="text-sm font-semibold">{seconds === null ? "…" : formatDuration(seconds)}</dd><dt className="scene-muted text-xs">Reading time</dt></div>
          <div><dd className="text-sm font-semibold">{bookmarks}</dd><dt className="scene-muted text-xs">Bookmarks</dt></div>
        </dl>
      </div>
      <p className="scene-muted mt-3 border-t border-white/10 pt-3 text-sm">
        {page >= total && total > 0 ? "You reached the last page." : `${Math.max(total - page, 0)} pages to go.`}
      </p>
    </SceneCard>
  );
}

export function ReaderPanels(props: {
  bookId: number; page: number; total: number; bookmarks: number; percent: number;
  paper: PaperTheme; onPaper: (p: PaperTheme) => void; focus: boolean; onFocus: (v: boolean) => void;
  show: { notes: boolean; settings: boolean; insights: boolean }; onHide: (k: "notes" | "settings" | "insights") => void;
}) {
  return (
    <>
      {props.show.notes && <YourNotes bookId={props.bookId} page={props.page} onClose={() => props.onHide("notes")} />}
      {props.show.settings && <ReadingSettings paper={props.paper} onPaper={props.onPaper} focus={props.focus} onFocus={props.onFocus} onClose={() => props.onHide("settings")} />}
      {props.show.insights && <ReadingInsights bookId={props.bookId} page={props.page} total={props.total} bookmarks={props.bookmarks} percent={props.percent} onClose={() => props.onHide("insights")} />}
    </>
  );
}
