import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "../../lib/api";
import type { Book } from "../../lib/books";
import { parseAuthors } from "../../lib/shelf";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { Input } from "../../components/ui/Input";

/** A cover picture from the camera roll is shrunk to a small JPEG before it is sent. */
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 480 / bmp.width);
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("no image"))), "image/jpeg", 0.85));
}

export function AddPhysicalDialog({ open, onClose, onAdded, categories }: {
  open: boolean; onClose: () => void; onAdded: () => void; categories: string[];
}) {
  const [title, setTitle] = useState(""), [authors, setAuthors] = useState(""), [publisher, setPublisher] = useState("");
  const [edition, setEdition] = useState(""), [category, setCategory] = useState("");
  const [cover, setCover] = useState<File | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) { setTitle(""); setAuthors(""); setPublisher(""); setEdition(""); setCategory(""); setCover(null); setError(""); } }, [open]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setError("Give the book a title."); return; }
    setBusy(true); setError("");
    try {
      const book = await api<Book>("/api/books/physical", { method: "POST", json: {
        title: title.trim(), authors: parseAuthors(authors), publisher: publisher.trim() || null,
        edition: edition.trim() || null, category: category.trim() || null } });
      if (cover) {
        try {
          const fd = new FormData();
          fd.append("cover", await shrink(cover), "cover.jpg");
          await api(`/api/books/${book.id}/cover`, { method: "PUT", body: fd });
        } catch { /* the book is saved; the cover can be added later */ }
      }
      onAdded(); onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the book.");
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Add a physical book">
      <form onSubmit={save} className="space-y-4 p-5">
        <h2 className="font-display text-xl font-semibold">Add a physical book</h2>
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus required />
        <Input label="Authors" value={authors} onChange={(e) => setAuthors(e.target.value)} hint="Separate several names with commas." />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Publisher" value={publisher} onChange={(e) => setPublisher(e.target.value)} />
          <Input label="Edition" value={edition} onChange={(e) => setEdition(e.target.value)} />
        </div>
        <Input label="Category" list="shelf-cats" value={category} onChange={(e) => setCategory(e.target.value)} hint="Pick one or type a new one." />
        <datalist id="shelf-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        <div>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => setCover(e.target.files?.[0] ?? null)} />
          <Button onClick={() => file.current?.click()}>{cover ? "Change cover picture" : "Add a cover picture"}</Button>
          {cover && <span className="ml-3 text-sm text-muted">{cover.name}</span>}
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Add to shelf"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
