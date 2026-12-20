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
  const auth = { Authorization: `Bearer ${key}`, apikey: key };
  const enc = (k: string) => k.split('/').map(encodeURIComponent).join('/');
  // First use on a new project: create the bucket, private, with the community's own limits.
  let ready: Promise<void> | null = null;
  const ensureBucket = () =>
    (ready ??= (async () => {
      const r = await fetch(`${base}/bucket/${encodeURIComponent(bucket)}`, { headers: auth });
      if (r.ok) {
        const info = (await r.json()) as { public?: boolean };
        if (info.public) throw new Error('storage bucket is public; it must be private');
        return;
      }
      const c = await fetch(`${base}/bucket`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: bucket, name: bucket, public: false, file_size_limit: 3 * 1024 * 1024, allowed_mime_types: ['video/mp4', 'image/webp', 'image/png', 'image/jpeg'] }),
      });
      if (!c.ok && c.status !== 409) throw new Error(`storage bucket ${c.status}`);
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
      if (!r.ok) throw new Error(`storage put ${r.status}`);
    },
    async get(k) {
      checkKey(k);
      const r = await fetch(`${base}/object/authenticated/${bucket}/${enc(k)}`, { headers: auth });
      if (r.status === 404 || r.status === 400) return null;
      if (!r.ok) throw new Error(`storage get ${r.status}`);
      return { bytes: new Uint8Array(await r.arrayBuffer()), type: r.headers.get('content-type') ?? 'application/octet-stream' };
    },
    async remove(keys) {
      if (!keys.length) return;
      keys.forEach(checkKey);
      const r = await fetch(`${base}/object/${bucket}`, { method: 'DELETE', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: keys }) });
      if (!r.ok) throw new Error(`storage remove ${r.status}`);
    },
  };
}

let cached: Storage | null = null;
export function storage(): Storage {
  if (cached) return cached;
  // Supabase when its server keys are present (as the Vercel integration adds them), else files.
  const driver = process.env.STORAGE_DRIVER ?? (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? 'supabase' : 'fs');
  // A hosted function has no writable disk worth keeping: no Supabase keys means no community.
  if (driver === 'fs' && process.env.VERCEL) throw Object.assign(new Error('storage not configured'), { code: 'unavailable' });
  if (driver === 'supabase') {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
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
