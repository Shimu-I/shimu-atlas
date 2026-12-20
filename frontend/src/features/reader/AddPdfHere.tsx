import { useRef, useState } from "react";
import { FileUp } from "lucide-react";
import type { Book } from "../../lib/books";
import { Button } from "../../components/ui/Button";
import { requestPersistence, saveDeviceFile, sha256Hex } from "../../lib/deviceFiles";

/** Shown when a book is in the library but its PDF has not been added on this device. Notes and progress still work. */
export function AddPdfHere({ book, onReady }: { book: Book; onReady: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pick(file: File | undefined) {
    if (!file || !book.pdf) return;
    setBusy(true); setError("");
    try {
      if ((await sha256Hex(file)) !== book.pdf.sha256) {
        setError("That is a different file. Choose the same PDF you added this book with.");
        return;
      }
      await saveDeviceFile(book.pdf.sha256, file);
      void requestPersistence();
      onReady();
    } catch {
      setError("This device could not store the PDF. Free some space and try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div role="status" className="glass mx-auto mt-16 max-w-md p-6">
      <FileUp aria-hidden className="mx-auto mb-3 text-accent-text" size={28} />
      <h2 className="font-display text-xl text-heading">Add the PDF on this device</h2>
      <p className="mt-2 text-sm text-muted">
        “{book.title}” is in your library, but its PDF is stored on the device where you added it. Choose the same file here to read it.
        Your notes, bookmarks and place in the book are already here.
      </p>
      {book.pdf && <p className="mt-2 truncate text-xs text-muted">Original file: {book.pdf.original_filename}</p>}
      <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => void pick(e.target.files?.[0])} />
      <Button variant="primary" className="mt-4" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Checking…" : "Choose the PDF"}</Button>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </div>
  );
}
