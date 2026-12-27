import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { peekBitmap, pixelRatio, renderBitmap } from "../../lib/pageBitmaps";
import { PAPERS, type PaperTheme } from "../../lib/readerPrefs";

export type CurlHandle = { draw: (progress: number) => void };

/** One side of the turning leaf, as a finished picture in the chosen paper look. */
function makeFace(bitmap: HTMLCanvasElement | null, w: number, h: number, paper: PaperTheme): HTMLCanvasElement {
  const spec = PAPERS[paper];
  const face = document.createElement("canvas");
  face.width = w; face.height = h;
  const ctx = face.getContext("2d")!;
  ctx.fillStyle = spec.sheet;
  ctx.fillRect(0, 0, w, h);
  if (!bitmap || bitmap.width === 0) return face;

  const tmp = document.createElement("canvas");
  tmp.width = bitmap.width; tmp.height = bitmap.height;
  const t = tmp.getContext("2d")!;
  const canFilter = typeof (t as { filter?: unknown }).filter === "string";
  if (spec.filter && canFilter) t.filter = spec.filter;
  t.drawImage(bitmap, 0, 0);
  if (spec.filter && !canFilter && paper === "midnight") {      // older Safari: plain inversion instead of the CSS filter
    t.globalCompositeOperation = "difference";
    t.fillStyle = "#ffffff";
    t.fillRect(0, 0, tmp.width, tmp.height);
  }
  ctx.globalCompositeOperation = spec.blend ? "multiply" : "source-over";
  ctx.drawImage(tmp, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  tmp.width = 0; tmp.height = 0;
  return face;
}

/** The turning page. It is drawn as many thin vertical strips laid along a bent sheet of paper and projected
 *  with perspective, so the page really curves as it lifts (the free edge leads, the spine side lags),
 *  is shaded by the angle it faces, and throws a soft shadow on the page below.
 *  `progress` runs 0 (lying on the right) to 1 (lying on the left). */
export function PageCurl({ pdf, scale, pageW, pageH, cols, frontPage, backPage, paper, handle }: {
  pdf: PDFDocumentProxy; scale: number; pageW: number; pageH: number; cols: 1 | 2;
  frontPage: number; backPage: number; paper: PaperTheme; handle: Ref<CurlHandle>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const faces = useRef<{ front?: HTMLCanvasElement; back?: HTMLCanvasElement }>({});
  const lastP = useRef(0);
  const padX = Math.round(pageW * 0.12);
  const padY = Math.round(pageH * 0.18);
  const dpr = pixelRatio();
  const cssW = cols * pageW + padX * 2;
  const cssH = pageH + padY * 2;

  const draw = (p: number) => {
    lastP.current = p;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const { front, back } = faces.current;
    if (!front || !back) return;

    const W = cols * pageW, H = pageH, S = (cols - 1) * pageW;        // spread box, spine position
    const cx = W / 2, cy = H / 2, D = pageW * 3.4;
    const theta = Math.PI * p;
    const lift = Math.sin(theta);                                   // 0 flat, 1 standing up
    const N = Math.max(48, Math.min(140, Math.round(pageW / 4)));
    const du = pageW / N;
    const bend = 0.62;                                              // how far the free edge leads the spine

    // Lay the strips along the bent sheet: a running (x, z) position, turned by the local angle.
    const xs: number[] = [0], zs: number[] = [0], phis: number[] = [];
    for (let i = 0; i < N; i++) {
      const u = (i + 0.5) / N;
      const phi = Math.min(Math.max(theta + bend * lift * (u - 0.5) + 0.22 * lift * (u * u - 1 / 3), 0), Math.PI);
      phis.push(phi);
      xs.push(xs[i] + du * Math.cos(phi));
      zs.push(zs[i] + du * Math.sin(phi));
    }
    const proj = (i: number) => {
      const k = D / (D - Math.min(zs[i], D * 0.8));
      return { X: cx + (S + xs[i] - cx) * k, k };
    };

    ctx.save();
    ctx.translate(padX, padY);

    // Shadow the leaf throws on the page below, on the side its free edge points to.
    const end = proj(N).X;
    const side = end >= S ? 1 : -1;
    const sw = pageW * 0.38;
    const g = ctx.createLinearGradient(end, 0, end + side * sw, 0);
    g.addColorStop(0, `rgba(0,0,0,${(0.36 * lift).toFixed(3)})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    ctx.fillStyle = g;
    ctx.fillRect(Math.min(end, end + side * sw), 0, sw, H);
    ctx.restore();

    // The strips, from the spine outwards (later strips are nearer the reader).
    const srcScale = front.width / pageW;
    for (let i = 0; i < N; i++) {
      const a = proj(i), b = proj(i + 1);
      const frontFacing = Math.cos(phis[i]) >= 0;
      const dx = Math.abs(b.X - a.X);
      if (dx < 0.35) continue;                                       // edge-on sliver: nothing worth drawing
      const x0 = Math.min(a.X, b.X), w = dx + 0.7;
      const k = (a.k + b.k) / 2, h = H * k, y = cy - h / 2;
      const face = frontFacing ? front : back;
      const u0 = i * du;
      const sx = frontFacing ? u0 * srcScale : (pageW - u0 - du) * srcScale;
      ctx.drawImage(face, sx, 0, du * srcScale, face.height, x0, y, w, h);
      // Shade by how far the paper has turned away from the light, plus a darker crease near the spine.
      const facing = Math.abs(Math.cos(phis[i]));
      const shade = 0.3 * Math.pow(1 - facing, 1.6) * (frontFacing ? 0.8 : 1) + 0.12 * lift * (1 - i / N);
      if (shade > 0.004) {
        ctx.fillStyle = `rgba(20,10,5,${Math.min(shade, 0.65).toFixed(3)})`;
        ctx.fillRect(x0, y, w, h);
      }
    }
    // A thin bright rim on the free edge makes the paper read as having thickness.
    const e = proj(N);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fillRect(e.X - 0.5, cy - (H * e.k) / 2, 1, H * e.k);
    ctx.restore();
  };

  useImperativeHandle(handle, () => ({ draw }));

  // Prepare both faces (instantly when the pages were drawn in advance) and show the current progress.
  useLayoutEffect(() => {
    let dead = false;
    const fw = Math.round(pageW * dpr), fh = Math.round(pageH * dpr);
    const build = (page: number, set: (c: HTMLCanvasElement) => void) => {
      if (page < 1) { set(makeFace(null, fw, fh, paper)); return; }
      const hit = peekBitmap(pdf, page, scale);
      if (hit) { set(makeFace(hit, fw, fh, paper)); return; }
      set(makeFace(null, fw, fh, paper));                       // a blank sheet until the page is drawn
      renderBitmap(pdf, page, scale).then((b) => { if (!dead) { set(makeFace(b, fw, fh, paper)); draw(lastP.current); } }).catch(() => undefined);
    };
    build(frontPage, (c) => { faces.current.front = c; });
    build(backPage, (c) => { faces.current.back = c; });
    draw(lastP.current);
    return () => { dead = true; };
  }, [pdf, scale, pageW, pageH, frontPage, backPage, paper]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { faces.current = {}; }, []);

  return (
    <canvas
      ref={canvasRef} aria-hidden data-testid="leaf"
      className="pointer-events-none absolute z-[5]"
      width={Math.round(cssW * dpr)} height={Math.round(cssH * dpr)}
      style={{ left: -padX, top: -padY, width: cssW, height: cssH }}
    />
  );
}
