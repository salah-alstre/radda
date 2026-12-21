// Object storage for community media. Everything is private: files are only ever served through
// the media function after it checks the post's status.
//   STORAGE_DRIVER=fs        → STORAGE_DIR (local development and tests)
//   STORAGE_DRIVER=supabase  → SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY + STORAGE_BUCKET (private bucket)
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

export type Bytes = Uint8Array<ArrayBuffer>;

export interface Stored {
  bytes: Bytes;
  type: string;
}

export interface Storage {
  put(key: string, bytes: Bytes, type: string): Promise<void>;
  get(key: string): Promise<Stored | null>;
  remove(keys: string[]): Promise<void>;
}

const KEY = /^[a-z0-9-]+(\/[a-z0-9.-]+)+$/;
function checkKey(key: string) {
  if (!KEY.test(key) || key.includes('..')) throw new Error('bad storage key');
}

function fsStorage(root: string): Storage {
  const file = (key: string) => {
    checkKey(key);
    const p = resolve(root, ...key.split('/'));
    if (!p.startsWith(resolve(root) + sep)) throw new Error('bad storage key');
    return p;
  };
  return {
    async put(key, bytes, type) {
      const p = file(key);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, bytes);
      await writeFile(p + '.type', type);
    },
    async get(key) {
      try {
        const p = file(key);
        return { bytes: new Uint8Array(await readFile(p)), type: await readFile(p + '.type', 'utf8') };
      } catch {
        return null;
      }
    },
    async remove(keys) {
      for (const k of keys) {
        const p = file(k);
        await rm(p, { force: true });
        await rm(p + '.type', { force: true });
      }
    },
  };
}

/**
 * Supabase Storage REST API with the service-role key (server only, never sent to browsers).
 * Upload (POST /object/{bucket}/{path}, x-upsert) and private download
 * (GET /object/authenticated/{bucket}/{path}) are as documented by Supabase; bulk delete
 * (DELETE /object/{bucket} with {prefixes}) follows supabase-js and must be checked once against
 * the test project before launch (docs/COMMUNITY.md).
 */
function supabaseStorage(url: string, key: string, bucket: string): Storage {
  const base = url.replace(/\/+$/, '') + '/storage/v1';
  // Legacy service-role keys are JWTs and go in both headers; the newer `sb_secret_…` keys are not
  // JWTs, so Supabase accepts them only as `apikey`.
  const auth: Record<string, string> = key.startsWith('sb_') ? { apikey: key } : { Authorization: `Bearer ${key}`, apikey: key };
  // Status and Supabase's short error text only (never keys, paths or bodies), for the server log.
  const failure = async (what: string, r: Response) => {
    let detail = '';
    try {
      const j = (await r.json()) as { error?: unknown; message?: unknown };
      detail = String(j.error ?? j.message ?? '').replace(/[^\w .:-]/g, '').slice(0, 80);
    } catch {
      /* not JSON */
    }
    return Object.assign(new Error(`storage ${what} ${r.status}${detail ? ` ${detail}` : ''}`), { code: 'storage' });
  };
  const enc = (k: string) => k.split('/').map(encodeURIComponent).join('/');
  // First use on a new project: create the bucket, private, with the community's own limits; an
  // existing bucket is brought up to these settings. Unchecked uploads are kept as
  // application/octet-stream until the server has verified them, so that type is allowed too.
  const settings = { public: false, file_size_limit: 3 * 1024 * 1024, allowed_mime_types: ['application/octet-stream', 'video/mp4', 'image/webp', 'image/png', 'image/jpeg', 'audio/mp4'] };
  let ready: Promise<void> | null = null;
  const ensureBucket = () =>
    (ready ??= (async () => {
      const r = await fetch(`${base}/bucket/${encodeURIComponent(bucket)}`, { headers: auth });
      if (r.ok) {
        const info = (await r.json()) as { public?: boolean; file_size_limit?: number | null; allowed_mime_types?: string[] | null };
        if (info.public) throw new Error('storage bucket is public; it must be private');
        const types = info.allowed_mime_types ?? [];
        if (info.file_size_limit === settings.file_size_limit && settings.allowed_mime_types.every((t) => types.includes(t))) return;
        // A preview deployment shares production's bucket: it never changes its settings.
        if (process.env.VERCEL_ENV === 'preview' && process.env.RADDA_PREVIEW_WRITES !== '1') return;
        const u = await fetch(`${base}/bucket/${encodeURIComponent(bucket)}`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
        if (!u.ok) throw await failure('bucket update', u);
        return;
      }
      const c = await fetch(`${base}/bucket`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: bucket, name: bucket, ...settings }),
      });
      if (!c.ok && c.status !== 409) throw await failure('bucket', c);
    })().catch((e) => {
      ready = null;
      throw e;
    }));
  return {
    async put(k, bytes, type) {
      checkKey(k);
      await ensureBucket();
      const r = await fetch(`${base}/object/${bucket}/${enc(k)}`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': type, 'x-upsert': 'true', 'Cache-Control': 'no-store' },
        body: bytes,
      });
      if (!r.ok) throw await failure('put', r);
    },
    async get(k) {
      checkKey(k);
      const r = await fetch(`${base}/object/authenticated/${bucket}/${enc(k)}`, { headers: auth });
      if (r.status === 404 || r.status === 400) return null;
      if (!r.ok) throw await failure('get', r);
      return { bytes: new Uint8Array(await r.arrayBuffer()), type: r.headers.get('content-type') ?? 'application/octet-stream' };
    },
    async remove(keys) {
      if (!keys.length) return;
      keys.forEach(checkKey);
      const r = await fetch(`${base}/object/${bucket}`, { method: 'DELETE', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: keys }) });
      if (!r.ok) throw await failure('remove', r);
    },
  };
}

/** The server key: the service-role key, or the newer secret key the integration also provides. */
const supabaseKey = () => process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;

let cached: Storage | null = null;
export function storage(): Storage {
  if (cached) return cached;
  // Supabase when its server keys are present (as the Vercel integration adds them), else files.
  const driver = process.env.STORAGE_DRIVER ?? (process.env.SUPABASE_URL && supabaseKey() ? 'supabase' : 'fs');
  // A hosted function has no writable disk worth keeping: no Supabase keys means no community.
  if (driver === 'fs' && process.env.VERCEL) throw Object.assign(new Error('storage not configured'), { code: 'unavailable' });
  if (driver === 'supabase') {
    const url = process.env.SUPABASE_URL;
    const key = supabaseKey();
    if (!url || !key) throw Object.assign(new Error('storage not configured'), { code: 'unavailable' });
    cached = supabaseStorage(url, key, process.env.STORAGE_BUCKET ?? 'community');
  } else {
    cached = fsStorage(resolve(process.env.STORAGE_DIR ?? '.local/storage'));
  }
  return cached;
}

/** Tests and the local server switch storage roots. */
export function resetStorage() {
  cached = null;
}
