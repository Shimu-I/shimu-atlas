/** PDFs kept on this device only, in the browser's Origin Private File System (OPFS).
 *  The file name is the book's SHA-256, so the same book is recognised on every device. */

const DIR = "atlas-books";

export const deviceFilesSupported = (): boolean =>
  typeof navigator !== "undefined" && !!navigator.storage?.getDirectory && typeof crypto !== "undefined" && !!crypto.subtle;

async function dir(create = true): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(DIR, { create });
}

export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function saveDeviceFile(sha: string, file: Blob): Promise<void> {
  const handle = await (await dir()).getFileHandle(`${sha}.pdf`, { create: true });
  const w = await handle.createWritable();
  try { await w.write(file); await w.close(); } catch (e) { await w.abort().catch(() => undefined); throw e; }
}

export async function getDeviceFile(sha: string): Promise<File | null> {
  if (!deviceFilesSupported()) return null;
  try { return await (await (await dir(false)).getFileHandle(`${sha}.pdf`)).getFile(); } catch { return null; }
}

export async function hasDeviceFile(sha: string): Promise<boolean> {
  return (await getDeviceFile(sha)) !== null;
}

export async function removeDeviceFile(sha: string): Promise<void> {
  if (!deviceFilesSupported()) return;
  try { await (await dir(false)).removeEntry(`${sha}.pdf`); } catch { /* already gone */ }
}

/** Ask the browser not to clear stored PDFs when space runs low. It may say no; that is fine. */
export async function requestPersistence(): Promise<boolean> {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}
