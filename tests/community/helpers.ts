// Test harness for the community API: a real Postgres (PGlite over the wire protocol, in memory),
// migrations, filesystem storage in a temp folder and synthetic media made with ffmpeg.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startLocalDb, type LocalDb } from '../../server/localdb.ts';
import { closeDb, migrate, asOwner } from '../../server/db.ts';
import { resetStorage } from '../../server/storage.ts';
import { handle } from '../../server/api.ts';
import { hashPassword } from '../../server/security.ts';

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');

export const ORIGIN = 'http://localhost:4173';

export interface Env {
  db: LocalDb;
  dir: string;
  stop(): Promise<void>;
}

export async function startEnv(): Promise<Env> {
  const dir = mkdtempSync(join(tmpdir(), 'radda-community-'));
  const port = 55000 + Math.floor(Math.random() * 5000);
  const db = await startLocalDb({ dataDir: null, port });
  process.env.DATABASE_URL = db.url;
  process.env.DATABASE_POOL_MAX = '1';
  process.env.STORAGE_DRIVER = 'fs';
  process.env.STORAGE_DIR = join(dir, 'storage');
  process.env.RADDA_LOCAL_BACKEND = '1';
  process.env.RATE_SALT = 'test-salt';
  process.env.CRON_SECRET = 'test-cron-secret';
  resetStorage();
  await migrate();
  return {
    db,
    dir,
    async stop() {
      await closeDb();
      await db.stop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** One browser: keeps its own cookies and client address. */
export class Client {
  cookies = new Map<string, string>();
  constructor(public ip = '10.0.0.' + Math.floor(Math.random() * 200 + 1)) {}

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    const h: Record<string, string> = { 'x-forwarded-for': this.ip, ...headers };
    if (method !== 'GET' && method !== 'HEAD' && !('x-radda' in headers)) h['x-radda'] = '1';
    if (this.cookies.size) h.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    let payload: BodyInit | undefined;
    if (body instanceof Uint8Array) {
      payload = body as unknown as BodyInit;
      h['content-type'] = 'application/octet-stream';
      h['content-length'] = String(body.length);
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      h['content-type'] = 'application/json';
    }
    const res = await handle(new Request(ORIGIN + path, { method, headers: h, body: payload }));
    const set = res.headers.get('set-cookie');
    if (set) {
      const [kv] = set.split(';');
      const [k, ...v] = kv.split('=');
      const val = v.join('=');
      if (/Max-Age=0/.test(set)) this.cookies.delete(k);
      else this.cookies.set(k, val);
    }
    return res;
  }

  async json<T = Record<string, unknown>>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<{ status: number; body: T }> {
    const r = await this.call(method, path, body, headers);
    const text = await r.text();
    return { status: r.status, body: (text ? JSON.parse(text) : {}) as T };
  }
}

export const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** Synthetic media made with ffmpeg, cached per run. */
export function makeMedia(dir: string) {
  const run = (args: string[], out: string) => {
    execFileSync(ffmpeg, ['-v', 'error', '-y', ...args, join(dir, out)]);
    return new Uint8Array(readFileSync(join(dir, out)));
  };
  return {
    /** Square H.264 + AAC, like Radda's exporter writes. */
    sticker: (seconds = 2, tone = 660) =>
      run(
        ['-f', 'lavfi', '-i', `testsrc2=size=512x512:rate=30:duration=${seconds}`, '-f', 'lavfi', '-i', `sine=frequency=${tone}:duration=${seconds}`,
          '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-profile:v', 'main', '-c:a', 'aac', '-b:a', '96k', '-shortest', '-map_metadata', '-1', '-movflags', '+faststart'],
        `sticker-${seconds}-${tone}.mp4`,
      ),
    silent: () => run(['-f', 'lavfi', '-i', 'testsrc2=size=512x512:rate=30:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-map_metadata', '-1'], 'silent.mp4'),
    tooLong: () =>
      run(['-f', 'lavfi', '-i', 'testsrc2=size=256x256:rate=10:duration=12', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-map_metadata', '-1'], 'long.mp4'),
    notSquare: () =>
      run(['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-map_metadata', '-1'], 'wide.mp4'),
    poster: () => run(['-f', 'lavfi', '-i', 'testsrc2=size=256x256', '-frames:v', '1', '-c:v', 'libwebp'], 'poster.webp'),
    posterPng: () => run(['-f', 'lavfi', '-i', 'testsrc2=size=256x256', '-frames:v', '1'], 'poster.png'),
    bigPoster: () => run(['-f', 'lavfi', '-i', 'testsrc2=size=1024x1024', '-frames:v', '1', '-c:v', 'libwebp'], 'big.webp'),
  };
}

export async function createAdmin(username: string, password: string) {
  const hash = await hashPassword(password);
  await asOwner((t) => t`insert into radda.admins (username, password_hash) values (${username}, ${hash})`);
}

let keyN = 0;
export const clientKey = () => `test-key-${Date.now().toString(36)}-${(keyN++).toString().padStart(4, '0')}`;

type PublishAnswer = { status: number; body: { publicId: string; status: string; recoveryCode: string | null; error?: string } };

/** Full publication by a client; returns the API answers. */
export async function publish(
  c: Client,
  files: { sticker: Uint8Array; poster: Uint8Array; base?: Uint8Array },
  meta: Partial<{ title: string; category: string; tags: string[]; captions: unknown; parentPublicId: string | null; key: string }> = {},
) {
  const desc = (b: Uint8Array, type: string) => ({ size: b.length, sha256: sha(b), type });
  const key = meta.key ?? clientKey();
  const created = await c.json<{ uploadId: string; error?: string; received: string[]; post?: { publicId: string } }>('POST', '/api/community/uploads', {
    clientKey: key,
    title: meta.title ?? 'ضحكتني',
    category: meta.category ?? 'funny',
    tags: meta.tags ?? ['ضحك'],
    durationMs: 2000,
    hasSound: true,
    files: {
      sticker: desc(files.sticker, 'video/mp4'),
      poster: desc(files.poster, 'image/webp'),
      ...(files.base ? { base: desc(files.base, 'video/mp4') } : {}),
    },
    captions: meta.captions ?? null,
    parentPublicId: meta.parentPublicId ?? null,
    consent: { version: 1, rights: true, publicReuse: true },
  });
  if (created.status !== 200) return { created, published: null as PublishAnswer | null };
  const id = created.body.uploadId;
  // Like the real client: a retry only sends what the server does not have yet.
  for (const [kind, b] of Object.entries(files)) {
    if (!b || created.body.received.includes(kind) || created.body.post) continue;
    const r = await c.json('PUT', `/api/community/uploads/${id}/${kind}`, b);
    if (r.status !== 200) return { created, published: r as unknown as PublishAnswer };
  }
  const published: PublishAnswer = await c.json<PublishAnswer['body']>('POST', `/api/community/uploads/${id}/publish`, {});
  return { created, published };
}
