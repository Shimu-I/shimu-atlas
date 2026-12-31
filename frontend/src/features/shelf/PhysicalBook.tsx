import { useState } from "react";
import type { Book } from "../../lib/books";

/** A steady 0-359 colour for a title, so a book without a cover still gets its own cloth binding. */
export function hueFor(title: string): number {
  let h = 0;
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

const PAGES = "repeating-linear-gradient(90deg,#fbf8f1 0 1px,#e3dccd 1px 2px)";

/** One book standing on the shelf: front cover, spine hinge, hardcover thickness and page edges, in real CSS 3D.
 *  The thickness scales with the tile (container units), so it looks right from phone to desktop. */
export function PhysicalBook({ book }: { book: Pick<Book, "id" | "title" | "authors" | "has_cover"> }) {
  const [failed, setFailed] = useState(false);
  const hue = hueFor(book.title);
  const cloth = `hsl(${hue} 38% 30%)`;
  const hasCover = book.has_cover && !failed;
  return (
    <div className="[container-type:inline-size]">
     <div className="phys-book" style={{ ["--t" as string]: "15cqw" }}>
      <div className="phys-body">
        {/* back board and spine are seen only when the book turns */}
        <div className="phys-face phys-back" style={{ background: cloth }} />
        <div className="phys-face phys-spine" style={{ background: `linear-gradient(90deg, hsl(${hue} 40% 20%), ${cloth})` }} />
        <div className="phys-face phys-pages" style={{ background: PAGES }} />
        <div className="phys-face phys-top" style={{ background: "linear-gradient(180deg,#d9d2c2,#fbf8f1)" }} />
        <div className="phys-face phys-front" style={{ background: hasCover ? "#e9e4da" : `linear-gradient(160deg, hsl(${hue} 45% 38%), hsl(${(hue + 40) % 360} 45% 22%))` }}>
          {hasCover ? (
            <img src={`/api/books/${book.id}/cover`} alt={`Cover of ${book.title}`} loading="lazy" decoding="async"
              onError={() => setFailed(true)} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full flex-col justify-between p-[9cqw] text-white" aria-hidden>
              <span className="font-display text-[8cqw] font-semibold leading-tight [text-wrap:balance]">{book.title}</span>
              <span className="text-[5.5cqw] opacity-80">{book.authors[0] ?? ""}</span>
            </div>
          )}
          <i className="phys-hinge" />
          <i className="phys-sheen" />
        </div>
      </div>
      <span className="phys-shadow" />
     </div>
    </div>
  );
}
