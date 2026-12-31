import { useCallback, useState } from "react";

/** The four paper looks from the design: Classic (warm cream), Clean (plain white),
 *  Midnight (dark page, light text) and Vintage (aged paper). */
export type PaperTheme = "classic" | "clean" | "midnight" | "vintage";

export interface Paper { label: string; sheet: string; filter?: string; blend: boolean; swatch: string }

export const PAPERS: Record<PaperTheme, Paper> = {
  classic: { label: "Classic", sheet: "#fdfaf3", blend: true, swatch: "linear-gradient(135deg,#fbf3df,#eadcb8)" },
  clean: { label: "Clean", sheet: "#ffffff", blend: false, swatch: "linear-gradient(135deg,#ffffff,#e9e9ee)" },
  midnight: { label: "Midnight", sheet: "#15131f", filter: "invert(0.92) hue-rotate(180deg) brightness(0.95)", blend: false, swatch: "linear-gradient(135deg,#1c1a2b,#0c0b14)" },
  vintage: { label: "Vintage", sheet: "#ecd9b0", filter: "sepia(0.55) saturate(0.9) brightness(0.97)", blend: true, swatch: "linear-gradient(135deg,#e7c996,#c99a5e)" },
};

export const PAPER_ORDER: PaperTheme[] = ["classic", "clean", "midnight", "vintage"];

const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: fine */ } };

/** A value remembered on this device (never sent to the server). */
export function useStored<T extends string>(key: string, fallback: T, allowed?: readonly T[]): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const raw = read(key) as T | null;
    return raw !== null && (!allowed || allowed.includes(raw)) ? raw : fallback;
  });
  const set = useCallback((v: T) => { setValue(v); write(key, v); }, [key]);
  return [value, set];
}

export function usePaper(): [PaperTheme, (p: PaperTheme) => void] {
  return useStored<PaperTheme>("atlas.reader.paper", "classic", PAPER_ORDER);
}
