import { useEffect, useState } from "react";

/** In-memory "show the old data now, refresh in the background" cache for GET requests.
 *  It lives only in this tab's memory: nothing is written to disk, it is emptied on sign-out,
 *  and any change you make (save, upload, delete, reading progress) empties it so you never
 *  see data you just changed. */
const store = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();
let version = 0;

export const peek = <T,>(key: string): T | undefined => store.get(key) as T | undefined;

export function clearCache() {
  version++;
  store.clear();
  inflight.clear();
}

/** One request per key at a time; the result is stored unless a change happened meanwhile. */
export function fetchCached<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const v = version;
  const p = fetcher()
    .then((data) => { if (v === version) store.set(key, data); return data; })
    .finally(() => { if (v === version) inflight.delete(key); });
  inflight.set(key, p);
  return p;
}

export interface Cached<T> { data: T | undefined; loading: boolean; error: string | undefined }

/** Returns cached data immediately (if any) and always refreshes it. `reloadKey` forces a refresh. */
export function useCached<T>(key: string | null, fetcher: () => Promise<T>, reloadKey = 0): Cached<T> {
  const [res, setRes] = useState<{ key: string; data?: T; error?: string } | null>(null);

  useEffect(() => {
    if (!key) return;
    let live = true;
    fetchCached(key, fetcher)
      .then((data) => { if (live) setRes({ key, data }); })
      .catch((e) => { if (live) setRes({ key, error: e instanceof Error ? e.message : "Could not load" }); });
    return () => { live = false; };
    // The fetcher is recreated every render; the key identifies the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reloadKey]);

  const fresh = res && res.key === key ? res : null;
  const data = fresh?.data ?? (key ? peek<T>(key) : undefined);
  const error = data === undefined ? fresh?.error : undefined;
  return { data, loading: key !== null && data === undefined && !error, error };
}
