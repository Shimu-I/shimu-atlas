import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import type { Book } from "../../lib/books";
import { coversFromPdf, type PageCover } from "../../lib/coverImport";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";

/** Attach covers from one PDF that has a cover on every page, in the same order as the books without a cover. */
export function CoversFromPdfDialog({ open, onClose, onDone, missing }: {
  open: boolean; onClose: () => void; onDone: () => void; missing: Book[];
}) {
  const [covers, setCovers] = useState<PageCover[]>([]);
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(""), [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);

  const reset = () => { urls.current.forEach(URL.revokeObjectURL); urls.current = []; setCovers([]); setError(""); setProgress(""); };
  useEffect(() => { if (!open) reset(); }, [open]);
  useEffect(() => () => { urls.current.forEach(URL.revokeObjectURL); }, []);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    reset(); setBusy(true);
    try {
      const list = await coversFromPdf(f, (d, t) => setProgress(`Reading page ${d} of ${t}…`));
      urls.current = list.map((c) => c.url);
      setCovers(list);
    } catch { setError("That PDF could not be read."); }
    finally { setBusy(false); setProgress(""); if (input.current) input.current.value = ""; }
  };

  const match = covers.length === missing.length;
  const attach = async () => {
    setBusy(true); setError("");
    try {
      for (let i = 0; i < missing.length; i++) {
        setProgress(`Saving ${i + 1} of ${missing.length}…`);
        const fd = new FormData();
        fd.append("cover", covers[i].blob, "cover.jpg");
        await api(`/api/books/${missing[i].id}/cover`, { method: "PUT", body: fd });
      }
      onDone(); onClose();
    } catch { setError("Saving stopped part-way. Covers already saved are kept; try again for the rest."); onDone(); }
    finally { setBusy(false); setProgress(""); }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Add covers from a PDF" className="!w-[min(94vw,52rem)]">
      <div className="space-y-4 p-5">
        <h2 className="font-display text-xl font-semibold">Add covers from a PDF</h2>
        <p className="text-sm text-muted">
          Choose a PDF with one cover on every page. Page 1 goes to the first book without a cover, page 2 to the second, and so on.
          You will see the pairs before anything is saved. {missing.length} book{missing.length === 1 ? "" : "s"} need a cover.
        </p>
        <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => void pick(e.target.files?.[0])} />
        <Button variant="primary" disabled={busy} onClick={() => input.current?.click()}>{covers.length ? "Choose another PDF" : "Choose the PDF"}</Button>
        {progress && <p role="status" className="text-sm text-muted">{progress}</p>}
        {covers.length > 0 && !match && (
          <p role="alert" className="text-sm text-danger">
            The PDF has {covers.length} covers but {missing.length} books need one. They must match so no cover lands on the wrong book.
          </p>
        )}
        {covers.length > 0 && (
          <ul className="grid max-h-[50dvh] grid-cols-3 gap-3 overflow-y-auto sm:grid-cols-5" aria-label="Cover and book pairs">
            {covers.map((c, i) => (
              <li key={c.page} className="text-center text-xs">
                <img src={c.url} alt={`Page ${c.page}`} className="mx-auto aspect-[3/4] w-full rounded-sm bg-surface-2 object-cover shadow" />
                <span className="mt-1 line-clamp-2 block text-muted">{missing[i]?.title ?? "No book for this page"}</span>
              </li>
            ))}
          </ul>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button variant="primary" disabled={busy || !match || covers.length === 0} onClick={() => void attach()}>Save these covers</Button>
        </div>
      </div>
    </Dialog>
  );
}
