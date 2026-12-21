// Browser client for مجتمع ردّة. Nothing here runs unless the visitor opens a community page or
// explicitly confirms a publication: opening, saving, exporting and sharing never call it.
import {
  CONSENT_VERSION,
  type CommunityCategory,
  type CommunityErrorCode,
  type CommunitySort,
  type CommunityStatus,
  type FeedPage,
  type MediaKind,
  type MyPost,
  type PublicCaption,
  type PublicPost,
  type PublishResult,
  type ReportReason,
  type UploadState,
  type UseKind,
} from './communityTypes';

export class CommunityError extends Error {
  code: CommunityErrorCode;
  status: number;
  constructor(code: CommunityErrorCode, status = 0) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

async function call<T>(method: string, path: string, body?: unknown, opts: { signal?: AbortSignal; raw?: Blob } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['X-Radda'] = '1';
  let payload: BodyInit | undefined;
  if (opts.raw) {
    payload = opts.raw;
    headers['Content-Type'] = 'application/octet-stream';
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers['Content-Type'] = 'application/json';
  }
  let r: Response;
  try {
    r = await fetch(path, { method, headers, body: payload, credentials: 'same-origin', signal: opts.signal, cache: 'no-store' });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new CommunityError('network');
  }
  let data: unknown = null;
  try {
    data = await r.json();
  } catch {
    /* empty or not JSON (e.g. host error page) */
  }
  if (!r.ok) {
    const code = (data as { error?: CommunityErrorCode } | null)?.error;
    throw new CommunityError(code ?? (r.status === 404 ? 'not-found' : r.status >= 500 ? 'unavailable' : 'unknown'), r.status);
  }
  return data as T;
}

export const getStatus = (signal?: AbortSignal) => call<CommunityStatus>('GET', '/api/community/status', undefined, { signal }).catch((): CommunityStatus => ({ available: false, uploadsPaused: true, reviewRequired: false, local: false }));

export function getFeed(q: { sort?: CommunitySort; cat?: CommunityCategory | null; q?: string; cursor?: string | null; ids?: string[]; featured?: boolean; limit?: number }, signal?: AbortSignal) {
  const p = new URLSearchParams();
  if (q.sort) p.set('sort', q.sort);
  if (q.cat) p.set('cat', q.cat);
  if (q.q) p.set('q', q.q);
  if (q.cursor) p.set('cursor', q.cursor);
  if (q.ids) p.set('ids', q.ids.join(','));
  if (q.featured) p.set('featured', '1');
  if (q.limit) p.set('limit', String(q.limit));
  return call<FeedPage>('GET', `/api/community/posts?${p}`, undefined, { signal });
}

export const getPost = (id: string, signal?: AbortSignal) => call<{ post: PublicPost; status: string; mine: boolean; liked: boolean }>('GET', `/api/community/posts/${encodeURIComponent(id)}`, undefined, { signal });
export const setLike = (id: string, on: boolean) => call<{ liked: boolean; likes: number }>('POST', `/api/community/posts/${id}/like`, { on });
/** Recorded only after a completed action (download prepared, copy opened in the editor). */
export const recordUse = (id: string, kind: UseKind) => call('POST', `/api/community/posts/${id}/use`, { kind }).catch(() => undefined);
export const report = (id: string, reason: ReportReason, details: string) => call('POST', `/api/community/posts/${id}/report`, { reason, details });
export const myPosts = () => call<{ posts: MyPost[] }>('GET', '/api/community/mine');
export const unpublish = (id: string) => call<{ status: string }>('POST', `/api/community/posts/${id}/unpublish`, {});
export const republish = (id: string) => call<{ status: string }>('POST', `/api/community/posts/${id}/republish`, {});
export const deletePost = (id: string) => call('DELETE', `/api/community/posts/${id}`);
export const newRecoveryCode = (id: string) => call<{ recoveryCode: string }>('POST', `/api/community/posts/${id}/recovery-code`, {});
export const recover = (publicId: string, code: string) => call<{ ok: true; publicId: string }>('POST', '/api/community/recover', { publicId, code: code.trim() });

/** Fetch a post's file for "use" / "remix" (same-origin, served only while the post is public). */
export async function fetchMedia(url: string, signal?: AbortSignal): Promise<Blob> {
  let r: Response;
  try {
    r = await fetch(url, { signal, credentials: 'same-origin' });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new CommunityError('network');
  }
  if (!r.ok) throw new CommunityError(r.status === 404 ? 'not-found' : 'unavailable', r.status);
  return r.blob();
}

// ───────────── publication ─────────────

// Hashes are cached by file identity: the files of an export never change, so the work can start as
// soon as "Public" is chosen (locally, nothing is sent) and a retry never hashes twice.
const hashes = new WeakMap<Blob, Promise<string>>();
export function sha256Of(b: Blob): Promise<string> {
  let h = hashes.get(b);
  if (!h) {
    h = b.arrayBuffer().then(async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((x) => x.toString(16).padStart(2, '0')).join(''));
    h.catch(() => hashes.delete(b));
    hashes.set(b, h);
  }
  return h;
}

export interface PublishInput {
  /** Same key for retries of one publication (prevents duplicates). */
  clientKey: string;
  title: string;
  category: CommunityCategory;
  tags: string[];
  durationMs: number;
  hasSound: boolean;
  files: Partial<Record<MediaKind, Blob>>;
  captions: PublicCaption[] | null;
  parentPublicId: string | null;
}

export type PublishStep = 'prepare' | 'upload' | 'check' | 'done';

/**
 * Upload and publish. Runs only from the explicit "Publish as Anonymous" action, in the open page
 * (never queued, never via the service worker). Retrying with the same clientKey resumes: files the
 * server already has are skipped, and an already published post is returned as is.
 */
export async function publish(
  input: PublishInput,
  onProgress: (step: PublishStep, ratio: number) => void,
  signal?: AbortSignal,
  onUpload?: (uploadId: string) => void,
  /** Measured durations of each part (ms), for diagnostics: hash, create, transfer, finalize. */
  onTiming?: (part: 'hash' | 'create' | 'transfer' | 'finalize', ms: number) => void,
): Promise<PublishResult> {
  onProgress('prepare', 0);
  const lap = (() => {
    let t = performance.now();
    return (part: 'hash' | 'create' | 'transfer' | 'finalize') => {
      const n = performance.now();
      onTiming?.(part, Math.round(n - t));
      t = n;
    };
  })();
  const kinds = (Object.keys(input.files) as MediaKind[]).filter((k) => input.files[k]);
  const files: Record<string, { size: number; sha256: string; type: string }> = {};
  for (const k of kinds) {
    const b = input.files[k]!;
    files[k] = { size: b.size, sha256: await sha256Of(b), type: b.type };
  }
  signal?.throwIfAborted();
  lap('hash');
  const state = await call<UploadState>(
    'POST',
    '/api/community/uploads',
    {
      clientKey: input.clientKey,
      title: input.title,
      category: input.category,
      tags: input.tags,
      durationMs: input.durationMs,
      hasSound: input.hasSound,
      files,
      captions: input.captions,
      parentPublicId: input.parentPublicId,
      consent: { version: CONSENT_VERSION, rights: true, publicReuse: true },
    },
    { signal },
  );
  onUpload?.(state.uploadId);
  lap('create');
  if (state.post) {
    onProgress('done', 1);
    return { publicId: state.post.publicId, status: state.post.status, recoveryCode: null };
  }
  const total = kinds.reduce((n, k) => n + input.files[k]!.size, 0);
  let sent = kinds.filter((k) => state.received.includes(k)).reduce((n, k) => n + input.files[k]!.size, 0);
  onProgress('upload', sent / total);
  for (const k of kinds) {
    if (state.received.includes(k)) continue;
    signal?.throwIfAborted();
    await call('PUT', `/api/community/uploads/${state.uploadId}/${k}`, undefined, { raw: input.files[k]!, signal });
    sent += input.files[k]!.size;
    onProgress('upload', sent / total);
  }
  signal?.throwIfAborted();
  lap('transfer');
  onProgress('check', 1);
  // Finalising is not abortable from here: once the server may have published, the outcome is
  // always read back (a cancelled request could otherwise hide a post that exists).
  const res = await call<PublishResult>('POST', `/api/community/uploads/${state.uploadId}/publish`, {});
  lap('finalize');
  onProgress('done', 1);
  return res;
}

/** Where an upload stands (used to settle an interrupted publication before reporting it). */
export const uploadStatus = (uploadId: string) => call<UploadState>('GET', `/api/community/uploads/${uploadId}`);

/** Abandon an unfinished publication: the server deletes the temporary files. */
export const cancelUpload = (uploadId: string) => call('DELETE', `/api/community/uploads/${uploadId}`).catch(() => undefined);

// ───────────── device-only lists ─────────────

const FAV = 'radda.favorites';
const MINE = 'radda.myPosts';
type Listener = () => void;
const listeners = new Set<Listener>();
const read = (k: string): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(k) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 500) : [];
  } catch {
    return [];
  }
};
const write = (k: string, v: string[]) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage full or blocked */
  }
  listeners.forEach((f) => f());
};

/** Favorites never leave the device. */
export const getFavorites = () => read(FAV);
export const isFavorite = (id: string) => read(FAV).includes(id);
export function toggleFavorite(id: string) {
  const list = read(FAV);
  write(FAV, list.includes(id) ? list.filter((x) => x !== id) : [id, ...list]);
}
/** Public ids this device published (to show "My posts" without asking the server first). */
export const rememberMine = (id: string) => write(MINE, [id, ...read(MINE).filter((x) => x !== id)]);
export const forgetMine = (id: string) => write(MINE, read(MINE).filter((x) => x !== id));
export const getMine = () => read(MINE);
export function subscribeLists(f: Listener) {
  listeners.add(f);
  const onStorage = (e: StorageEvent) => (e.key === FAV || e.key === MINE) && f();
  addEventListener('storage', onStorage);
  return () => {
    listeners.delete(f);
    removeEventListener('storage', onStorage);
  };
}

export const newClientKey = () => {
  const b = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export function permalink(publicId: string, lang: 'ar' | 'en') {
  return `${location.origin}${lang === 'en' ? '/en' : ''}/community/${publicId}/`;
}
