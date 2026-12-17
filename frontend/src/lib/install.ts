import { useSyncExternalStore } from "react";

/** The browser's install prompt event is not in TypeScript's DOM types. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const mm = window.matchMedia?.("(display-mode: standalone)").matches ?? false;
  return mm || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Call once at startup: the install event fires early, before any settings screen exists. */
export function listenForInstall(): void {
  installed = isStandalone();
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => { installed = true; deferred = null; emit(); });
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const ev = deferred;
  deferred = null;
  emit();
  await ev.prompt();
  return (await ev.userChoice).outcome === "accepted";
}

const snapshot = () => `${installed ? 1 : 0}${deferred ? 1 : 0}`;
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

export function useInstall() {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  return {
    installed: s[0] === "1",
    canPrompt: s[1] === "1",
    secure: typeof window !== "undefined" && window.isSecureContext,
    install: promptInstall,
  };
}

/** Test helper: reset module state. */
export function _resetInstallForTests(): void { deferred = null; installed = false; listeners.clear(); }
