import { openDB, type IDBPDatabase } from 'idb';
import type { AudioOrigin, EditState, SourceKind } from './types';
import { AppError, toAppError } from './errors';
import { newId } from './id';
export { newId };

// Projects live only in this browser's IndexedDB. Nothing is uploaded.

export interface StoredAudio {
  id: string;
  origin: AudioOrigin;
  name: string;
  blob?: Blob;
  effectId?: string;
}

export interface StoredProject {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  sourceKind: SourceKind;
  sourceName: string;
  isExample: boolean;
  source: Blob | null;
  mask: Blob | null;
  thumb: Blob | null;
  edit: EditState;
  audios: StoredAudio[];
  favorite?: boolean;
  /** Collection name; absent/null = not in a collection. */
  collection?: string | null;
}

export type ProjectMeta = Pick<StoredProject, 'id' | 'name' | 'createdAt' | 'updatedAt' | 'sourceKind' | 'sourceName' | 'thumb' | 'favorite' | 'collection'> & {
  /** Bytes the project takes (media, mask, thumbnail, sounds, fonts). */
  size: number;
};

const DB = 'radda';
let dbp: Promise<IDBPDatabase> | null = null;

function db() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new AppError('storage-unavailable'));
  dbp ??= openDB(DB, 2, {
    upgrade(d, oldVersion) {
      if (oldVersion < 1) {
        const s = d.createObjectStore('projects', { keyPath: 'id' });
        s.createIndex('updatedAt', 'updatedAt');
      }
      // v2: autosaved draft of the open project (crash/close recovery). Projects are untouched.
      if (oldVersion < 2) d.createObjectStore('drafts');
    },
    // Another tab (a newer Radda) upgrades or deletes the database: let go so it is not blocked;
    // the next call reopens it.
    blocking(_cur, _next, ev) {
      (ev.target as IDBDatabase).close();
      dbp = null;
    },
  }).catch((e) => {
    dbp = null;
    throw toAppError(e, 'storage-unavailable');
  });
  return dbp;
}

const wrap = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (e) {
    throw toAppError(e, 'storage-unavailable');
  }
};

/**
 * Blobs are stored as raw bytes: WebKit private sessions (Safari private browsing, and WebKit
 * test browsers) reject Blob values in IndexedDB but accept ArrayBuffers. Older records that hold
 * real Blobs are read unchanged.
 */
interface PackedBlob {
  __radda_blob: ArrayBuffer;
  type: string;
}
const isPacked = (v: unknown): v is PackedBlob => !!v && typeof v === 'object' && '__radda_blob' in (v as object);

export async function packBlobs<T>(v: T, depth = 0): Promise<T> {
  if (v instanceof Blob) return { __radda_blob: await v.arrayBuffer(), type: v.type } as unknown as T;
  if (depth > 6 || v === null || typeof v !== 'object' || ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return v;
  if (Array.isArray(v)) return (await Promise.all(v.map((x) => packBlobs(x, depth + 1)))) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = await packBlobs(x, depth + 1);
  return out as T;
}

export function unpackBlobs<T>(v: T, depth = 0): T {
  if (isPacked(v)) return new Blob([v.__radda_blob], { type: v.type }) as unknown as T;
  if (depth > 6 || v === null || typeof v !== 'object' || v instanceof Blob || ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return v;
  if (Array.isArray(v)) return v.map((x) => unpackBlobs(x, depth + 1)) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = unpackBlobs(x, depth + 1);
  return out as T;
}

export const saveProject = (p: StoredProject) => wrap(async () => void (await (await db()).put('projects', await packBlobs(p))));
export const getProject = (id: string) =>
  wrap(async () => {
    const p = (await (await db()).get('projects', id)) as StoredProject | undefined;
    return p && unpackBlobs(p);
  });
export const deleteProject = (id: string) => wrap(async () => (await db()).delete('projects', id));

export const listProjects = () =>
  wrap(async () => {
    const all = (await (await db()).getAll('projects')) as StoredProject[];
    return all
      .map((p) => ({ id: p.id, name: p.name, createdAt: p.createdAt, updatedAt: p.updatedAt, sourceKind: p.sourceKind, sourceName: p.sourceName, thumb: unpackBlobs(p.thumb), favorite: !!p.favorite, collection: p.collection ?? null, size: bytesIn(p) }))
      .sort((a, b) => b.updatedAt - a.updatedAt) as ProjectMeta[];
  });

export const renameProject = (id: string, name: string) =>
  wrap(async () => {
    const d = await db();
    const p = (await d.get('projects', id)) as StoredProject | undefined;
    if (p) await d.put('projects', { ...p, name, updatedAt: Date.now() });
  });

export const duplicateProject = (id: string, suffix: string) =>
  wrap(async () => {
    const d = await db();
    const p = (await d.get('projects', id)) as StoredProject | undefined;
    if (!p) return null;
    const now = Date.now();
    const copy = { ...p, id: newId(), name: `${p.name} (${suffix})`, createdAt: now, updatedAt: now };
    await d.put('projects', copy);
    return copy.id;
  });

/** Approximate stored size: every Blob / packed byte buffer inside a record. */
export function bytesIn(v: unknown, depth = 0): number {
  if (!v || typeof v !== 'object' || depth > 6) return 0;
  if (v instanceof Blob) return v.size;
  if (v instanceof ArrayBuffer) return v.byteLength;
  if (ArrayBuffer.isView(v)) return v.byteLength;
  if (Array.isArray(v)) return v.reduce((s: number, x) => s + bytesIn(x, depth + 1), 0);
  return Object.values(v as Record<string, unknown>).reduce((s: number, x) => s + bytesIn(x, depth + 1), 0);
}

/** Change library-only fields without touching the project's edit time. */
const patchMeta = (id: string, p: Partial<Pick<StoredProject, 'favorite' | 'collection'>>) =>
  wrap(async () => {
    const d = await db();
    const cur = await d.get('projects', id);
    if (cur) await d.put('projects', { ...cur, ...p });
  });
export const setFavorite = (id: string, favorite: boolean) => patchMeta(id, { favorite });
export const setCollection = (id: string, collection: string | null) => patchMeta(id, { collection: collection?.trim() || null });

// ── Draft (autosave) ──
// Three kinds of keys in the 'drafts' store: 'source' (written once per opened file), 'audio:<id>'
// (once per sound) and 'state' (the edit, debounced). A token ties them to one editing session.

export interface DraftState {
  token: string;
  projectId: string | null;
  name: string;
  sourceKind: SourceKind;
  sourceName: string;
  isExample: boolean;
  mask: Blob | null;
  thumb: Blob | null;
  edit: EditState;
  audios: Omit<StoredAudio, 'blob'>[];
  updatedAt: number;
}

export const putDraftSource = (token: string, blob: Blob | null) =>
  wrap(async () => {
    const d = await db();
    await d.clear('drafts');
    await d.put('drafts', { token, blob: blob && (await packBlobs(blob)) }, 'source');
  });
export const putDraftAudio = (id: string, blob: Blob) => wrap(async () => void (await (await db()).put('drafts', await packBlobs(blob), `audio:${id}`)));
export const putDraftState = (st: DraftState) => wrap(async () => void (await (await db()).put('drafts', await packBlobs(st), 'state')));
export const dropDraftState = () => wrap(async () => void (await (await db()).delete('drafts', 'state')));
export const clearDraft = () => wrap(async () => void (await (await db()).clear('drafts')));

/** The autosaved draft as a project record (with `projectId` of the saved project it edits), if complete. */
export async function getDraft(): Promise<(StoredProject & { projectId: string | null }) | null> {
  try {
    const d = await db();
    const st = unpackBlobs((await d.get('drafts', 'state')) as DraftState | undefined);
    const src = unpackBlobs((await d.get('drafts', 'source')) as { token: string; blob: Blob | null } | undefined);
    if (!st || !src || st.token !== src.token || (!src.blob && !st.isExample)) return null;
    const audios: StoredAudio[] = [];
    for (const a of st.audios) {
      const blob = a.origin === 'effect' ? undefined : unpackBlobs((await d.get('drafts', `audio:${a.id}`)) as Blob | undefined);
      if (a.origin !== 'effect' && !blob) continue;
      audios.push({ ...a, blob });
    }
    return {
      id: st.projectId ?? 'draft',
      projectId: st.projectId,
      name: st.name,
      createdAt: st.updatedAt,
      updatedAt: st.updatedAt,
      sourceKind: st.sourceKind,
      sourceName: st.sourceName,
      isExample: st.isExample,
      source: src.blob,
      mask: st.mask,
      thumb: st.thumb,
      edit: st.edit,
      audios,
    };
  } catch {
    return null;
  }
}

// ── Backup file ──
// Layout: "RDBK" · u32 format version · u32 JSON length · JSON · raw bytes of every media blob.
// The JSON holds the project records with each blob replaced by { $b: index, type }.

const MAGIC = 'RDBK';
const BACKUP_VERSION = 1;

export async function makeBackup(): Promise<Blob> {
  const all = (await wrap(async () => (await db()).getAll('projects'))) as StoredProject[];
  const bufs: ArrayBuffer[] = [];
  const types: string[] = [];
  const swap = (v: unknown, depth = 0): unknown => {
    if (v && typeof v === 'object' && '__radda_blob' in (v as object)) {
      const pb = v as { __radda_blob: ArrayBuffer; type: string };
      bufs.push(pb.__radda_blob);
      types.push(pb.type);
      return { $b: bufs.length - 1, type: pb.type };
    }
    if (!v || typeof v !== 'object' || depth > 8 || ArrayBuffer.isView(v)) return v;
    if (Array.isArray(v)) return v.map((x) => swap(x, depth + 1));
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, swap(x, depth + 1)]));
  };
  const projects = [];
  for (const p of all) projects.push(swap(await packBlobs(p)));
  const json = new TextEncoder().encode(JSON.stringify({ app: 'radda', version: BACKUP_VERSION, createdAt: Date.now(), projects, sizes: bufs.map((b) => b.byteLength), types }));
  const head = new DataView(new ArrayBuffer(12));
  new TextEncoder().encodeInto(MAGIC, new Uint8Array(head.buffer, 0, 4));
  head.setUint32(4, BACKUP_VERSION, true);
  head.setUint32(8, json.byteLength, true);
  return new Blob([head.buffer, json, ...bufs], { type: 'application/octet-stream' });
}

/** Add the projects of a backup file. Existing projects are never overwritten: newer copies come in as duplicates. */
export async function restoreBackup(file: Blob): Promise<{ added: number; skipped: number }> {
  const buf = await file.arrayBuffer();
  if (buf.byteLength < 12 || new TextDecoder().decode(buf.slice(0, 4)) !== MAGIC) throw new AppError('backup-invalid');
  const dv = new DataView(buf);
  const version = dv.getUint32(4, true);
  const len = dv.getUint32(8, true);
  if (version > BACKUP_VERSION || 12 + len > buf.byteLength) throw new AppError('backup-invalid', `v${version}`);
  let meta: { app: string; projects: unknown[]; sizes: number[]; types: string[] };
  try {
    meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, len)));
  } catch {
    throw new AppError('backup-invalid', 'json');
  }
  if (meta.app !== 'radda' || !Array.isArray(meta.projects)) throw new AppError('backup-invalid', 'app');
  const offsets: number[] = [];
  let off = 12 + len;
  for (const n of meta.sizes) {
    offsets.push(off);
    off += n;
  }
  if (off > buf.byteLength) throw new AppError('backup-invalid', 'truncated');
  const unswap = (v: unknown, depth = 0): unknown => {
    if (v && typeof v === 'object' && '$b' in (v as object)) {
      const i = (v as { $b: number }).$b;
      return { __radda_blob: buf.slice(offsets[i], offsets[i] + meta.sizes[i]), type: meta.types[i] ?? '' };
    }
    if (!v || typeof v !== 'object' || depth > 8) return v;
    if (Array.isArray(v)) return v.map((x) => unswap(x, depth + 1));
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, unswap(x, depth + 1)]));
  };
  return wrap(async () => {
    const d = await db();
    let added = 0;
    let skipped = 0;
    for (const raw of meta.projects) {
      const p = unswap(raw) as StoredProject;
      if (!p || typeof p.id !== 'string' || !p.edit) {
        skipped++;
        continue;
      }
      const cur = (await d.get('projects', p.id)) as StoredProject | undefined;
      if (cur && cur.updatedAt === p.updatedAt) {
        skipped++;
        continue;
      }
      await d.put('projects', cur ? { ...p, id: newId() } : p);
      added++;
    }
    return { added, skipped };
  });
}

/** Ask the browser not to clear this site's storage under pressure. */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
export async function isPersisted(): Promise<boolean | null> {
  try {
    return (await navigator.storage?.persisted?.()) ?? null;
  } catch {
    return null;
  }
}

/** Removes every project and Radda setting from this browser. */
export async function clearAllData() {
  try {
    const d = await db().catch(() => null);
    d?.close();
  } finally {
    dbp = null;
  }
  // Projects, and the copy of the latest export kept for returning from WhatsApp.
  for (const name of [DB, 'radda-exports'])
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase(name);
      r.onsuccess = r.onerror = r.onblocked = () => resolve();
    });
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith('radda.'))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}


export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e ? { usage: e.usage ?? 0, quota: e.quota ?? 0 } : null;
  } catch {
    return null;
  }
}
