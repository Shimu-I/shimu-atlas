import { useRef, useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, CircleAlert, Loader2, UploadCloud } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import type { Book } from "../../lib/books";
import { Dialog } from "../../components/ui/Dialog";
import { Button } from "../../components/ui/Button";
import { deviceFilesSupported, requestPersistence, saveDeviceFile, sha256Hex, removeDeviceFile } from "../../lib/deviceFiles";
import { outlineKey, storeOutline } from "../../lib/outline";
import { MAX_PDF_MB, PdfImportError, readPdfDetails } from "../../lib/pdfImport";

/** Reads the PDF in this browser, keeps the file on this device and sends only details and a small cover to the server. */
async function importOnDevice(file: File): Promise<Book> {
  if (file.size > MAX_PDF_MB * 1024 * 1024) throw new PdfImportError(`This file is larger than the ${MAX_PDF_MB} MB limit.`);
  const details = await readPdfDetails(file);
  const sha = await sha256Hex(file);
  storeOutline(outlineKey(sha), details.outline);
  const fd = new FormData();
  fd.append("sha256", sha);
  fd.append("filename", file.name);
  fd.append("size_bytes", String(file.size));
  fd.append("page_count", String(details.pageCount));
  if (details.title) fd.append("title", details.title);
  if (details.author) fd.append("author", details.author);
  if (details.cover) fd.append("cover", details.cover, "cover.jpg");
  let book: Book;
  try {
    book = await api<Book>("/api/books/register", { method: "POST", body: fd });
  } catch (e) {
    // Already in the library from another device: keep a copy here too, so it opens without the network.
    if (e instanceof ApiError && e.status === 409) await saveDeviceFile(sha, file).catch(() => undefined);
    throw e;
  }
  try { await saveDeviceFile(sha, file); } catch {
    await api(`/api/books/${book.id}`, { method: "DELETE" }).catch(() => undefined);
    await removeDeviceFile(sha);
    throw new PdfImportError("This device could not store the PDF. Free some space and try again.");
  }
  void requestPersistence();
  return book;
}

type Item = {
  id: number; name: string;
  state: "uploading" | "done" | "duplicate" | "error";
  message?: string; bookId?: number;
};
let seq = 1;

/** Adds PDFs one at a time (the file stays on this device when the browser supports it). Titles and authors are read from the PDF itself and can be edited afterwards. */
export function AddBookDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const patch = (id: number, p: Partial<Item>) => setItems((l) => l.map((i) => (i.id === id ? { ...i, ...p } : i)));

  async function uploadAll(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    const queued = files.map((f) => ({ id: seq++, name: f.name, state: "uploading" as const }));
    setItems((l) => [...queued, ...l]);
    let added = 0;
    for (let i = 0; i < files.length; i++) {
      const { id } = queued[i];
      try {
        let book: Book;
        if (deviceFilesSupported()) book = await importOnDevice(files[i]);
        else {
          const fd = new FormData();
          fd.append("file", files[i]);
          book = await api<Book>("/api/books/upload", { method: "POST", body: fd });
        }
        patch(id, { state: "done", bookId: book.id, message: `Added as “${book.title}”` });
        added++;
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) patch(id, { state: "duplicate", message: e.message, bookId: Number(e.data.book_id) });
        else patch(id, { state: "error", message: e instanceof ApiError || e instanceof PdfImportError ? e.message : "Upload failed. Is the server running?" });
      }
    }
    setBusy(false);
    if (added) onAdded();
  }

  const pick = (list: FileList | null) => { void uploadAll(Array.from(list ?? [])); if (input.current) input.current.value = ""; };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); if (!busy) pick(e.dataTransfer.files); };

  return (
    <Dialog open={open} onClose={() => { if (!busy) { setItems([]); onClose(); } }} title="Add books">
      <div className="p-5">
        <h2 className="font-display text-2xl text-heading">Add books</h2>
        <p className="mt-1 text-sm text-muted">Choose PDF files. Duplicates are detected automatically, and you can edit details afterwards.</p>
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
          className={`mt-4 rounded-panel border border-dashed p-6 text-center ${drag ? "border-accent bg-surface-2" : "border-line-strong"}`}
        >
          <UploadCloud aria-hidden className="mx-auto mb-2 text-accent-text" size={26} />
          <p className="mb-3 text-sm text-muted">Drag PDFs here, or</p>
          <input ref={input} id="pdf-input" type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => pick(e.target.files)} />
          <Button variant="primary" disabled={busy} onClick={() => input.current?.click()}>Choose PDF files</Button>
        </div>
        {items.length > 0 && (
          <ul aria-live="polite" className="mt-4 flex max-h-64 flex-col gap-2 overflow-y-auto">
            {items.map((i) => (
              <li key={i.id} className="flex items-start gap-2.5 rounded-control border border-line p-2.5 text-sm">
                {i.state === "uploading" && <Loader2 aria-label="Uploading" size={16} className="mt-0.5 shrink-0 animate-spin text-muted" />}
                {i.state === "done" && <CheckCircle2 aria-label="Added" size={16} className="mt-0.5 shrink-0 text-accent-text" />}
                {(i.state === "error" || i.state === "duplicate") && <CircleAlert aria-label={i.state === "error" ? "Failed" : "Duplicate"} size={16} className="mt-0.5 shrink-0 text-danger" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{i.name}</div>
                  {i.message && <div className={i.state === "error" ? "text-danger" : "text-muted"}>{i.message}</div>}
                </div>
                {i.bookId && i.state !== "error" && <Link to={`/library/${i.bookId}`} onClick={onClose} className="shrink-0 text-accent-text underline">Open</Link>}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-5 flex justify-end">
          <Button disabled={busy} onClick={() => { setItems([]); onClose(); }}>{items.length ? "Done" : "Cancel"}</Button>
        </div>
      </div>
    </Dialog>
  );
}
