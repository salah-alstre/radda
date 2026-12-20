// Files exported recently, newest first, so a file can be saved or shared again without exporting
// it again. All of them are kept in memory for this visit. The newest one is also kept on this
// device (IndexedDB, never uploaded) so it is still there when the user comes back from WhatsApp,
// even if the phone reloaded the page meanwhile. It is replaced by the next export, expires after
// 7 days, and can be deleted from the list.

export interface RecentExport {
  id: number;
  label: string;
  files: File[];
  at: number;
  /** Restored from the device copy (exported during an earlier visit). */
  restored?: boolean;
}

const MAX = 8;
const KEEP_MS = 7 * 24 * 3600 * 1000;
const KEEP_BYTES = 25 * 1024 * 1024;
const DB = 'radda-exports';
const STORE = 'last';

let list: RecentExport[] = [];
let seq = 0;
let restoring: Promise<void> | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const db = await openDb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const t = db.transaction(STORE, mode);
      const r = run(t.objectStore(STORE));
      t.oncomplete = () => {
        db.close();
        resolve(r.result);
      };
      t.onerror = t.onabort = () => {
        db.close();
        resolve(undefined);
      };
    } catch {
      db.close();
      resolve(undefined);
    }
  });
}

interface Stored {
  label: string;
  at: number;
  files: { name: string; type: string; lastModified: number; blob: Blob }[];
}

function persist(r: RecentExport) {
  const size = r.files.reduce((n, f) => n + f.size, 0);
  if (size > KEEP_BYTES) return;
  // Stored as Blobs with their names (Safari stores Files unreliably across versions).
  const v: Stored = { label: r.label, at: r.at, files: r.files.map((f) => ({ name: f.name, type: f.type, lastModified: f.lastModified, blob: f })) };
  void tx('readwrite', (s) => s.put(v, 'last'));
}

/** Bring back the device copy of the newest export (once per visit). */
export function restoreRecentExports(): Promise<void> {
  restoring ??= (async () => {
    const v = (await tx<Stored>('readonly', (s) => s.get('last'))) as Stored | undefined;
    if (!v?.files?.length) return;
    if (Date.now() - v.at > KEEP_MS) {
      void tx('readwrite', (s) => s.delete('last'));
      return;
    }
    const files = v.files.map((f) => new File([f.blob], f.name, { type: f.type, lastModified: f.lastModified }));
    if (list.some((r) => r.at === v.at)) return;
    list = [...list, { id: ++seq, label: v.label, files, at: v.at, restored: true }].sort((a, b) => b.at - a.at).slice(0, MAX);
    emit();
  })();
  return restoring;
}

export function addRecentExport(label: string, files: File[]) {
  // The same files again (a re-export that changed nothing) move to the top instead of repeating.
  const entry: RecentExport = { id: ++seq, label, files, at: Date.now() };
  list = [entry, ...list.filter((r) => !(r.files.length === files.length && r.files.every((f, i) => f === files[i])))].slice(0, MAX);
  persist(entry);
  emit();
}

/** Forget one entry; if it is the one kept on the device, delete that copy too. */
export async function removeRecentExport(id: number) {
  const r = list.find((x) => x.id === id);
  // Delete the device copy first, so the list on screen never shows a removal that a quick reload
  // would undo.
  if (r) {
    try {
      const v = (await tx<Stored>('readonly', (s) => s.get('last'))) as Stored | undefined;
      if (v && v.at === r.at) await tx('readwrite', (s) => s.delete('last'));
    } catch {
      /* storage unavailable: nothing was kept on the device */
    }
  }
  list = list.filter((x) => x.id !== id);
  emit();
}

export const getRecentExports = () => list;
export function subscribeRecentExports(f: () => void) {
  subs.add(f);
  return () => void subs.delete(f);
}
