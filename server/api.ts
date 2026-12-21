// مجتمع ردّة API: one Web-standard handler (Request → Response) used by the Vercel function
// (api/index.ts) and by the local dev/preview server (vite.config.ts).
//
// Rules enforced here and in the database:
// * Browsing needs no identity. A guest session is created only to publish, like or recover.
// * Mutations need the `X-Radda: 1` header and a same-origin request (CSRF), plus server limits.
// * Responses use an allowlisted public projection: no owner ids, storage keys, reports or
//   recovery data. Media is served only while the post is published (or to its owner/admins).
// * Nothing here logs request bodies, tokens, codes or media.
import { asApi, asOwner, databaseUrl, type Identity, type Tx } from './db.ts';
import { storage } from './storage.ts';
import { EXT, MediaError, validate } from './media.ts';
import {
  ADMIN_COOKIE,
  GUEST_COOKIE,
  actorHash,
  allow,
  checkPassword,
  hashPassword,
  checkVerifier,
  cookie,
  limit,
  makeVerifier,
  publicId,
  readCookie,
  recoveryCode,
  sha256,
  sha256Hex,
  token,
} from './security.ts';
import {
  COMMUNITY_CATEGORIES,
  CONSENT_VERSION,
  LIMITS,
  PUBLIC_ID_RE,
  REPORT_REASONS,
  REP_VERSION,
  REP_VERSION_ALPHA,
  MEDIA_KINDS,
  normalizeSearch,
  type CommunityCategory,
  type CommunityErrorCode,
  type MediaKind,
  type PublicCaption,
  type PublicPost,
  type UploadRequest,
} from '../src/lib/communityTypes.ts';

class ApiError extends Error {
  status: number;
  code: CommunityErrorCode;
  constructor(status: number, code: CommunityErrorCode) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
const fail = (status: number, code: CommunityErrorCode): never => {
  throw new ApiError(status, code);
};

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });

type Post = {
  id: string;
  public_id: string;
  owner_guest: string | null;
  status: string;
  title: string;
  category: CommunityCategory;
  tags: string[];
  duration_ms: number;
  has_sound: boolean;
  files: Record<string, { key: string; size: number; type: string; sha: string }>;
  captions: PublicCaption[] | null;
  rep_version: number;
  parent_id: string | null;
  featured_at: Date | null;
  likes: number;
  uses: number;
  published_at: Date | null;
  created_at: Date;
  parent_public_id?: string | null;
  parent_title?: string | null;
  bytes: number;
};

const POST_COLS = `p.id, p.public_id, p.owner_guest, p.status, p.title, p.category, p.tags, p.duration_ms, p.has_sound, p.files, p.captions,
  p.rep_version, p.parent_id, p.featured_at, p.likes, p.uses, p.published_at, p.created_at, p.bytes,
  pp.public_id as parent_public_id, pp.title as parent_title`;

function mediaUrl(p: Post, kind: string) {
  const f = p.files[kind];
  return f ? `/api/community/media/${p.public_id}/${kind}?v=${f.sha.slice(0, 12)}` : null;
}

function toPublic(p: Post): PublicPost {
  return {
    publicId: p.public_id,
    title: p.title,
    category: p.category,
    tags: p.tags,
    durationMs: p.duration_ms,
    hasSound: p.has_sound,
    likes: p.likes,
    uses: p.uses,
    publishedAt: (p.published_at ?? p.created_at).toISOString(),
    featured: !!p.featured_at,
    parent: p.parent_public_id ? { publicId: p.parent_public_id, title: p.parent_title ?? '' } : null,
    media: {
      sticker: mediaUrl(p, 'sticker') ?? '',
      poster: mediaUrl(p, 'poster') ?? '',
      base: mediaUrl(p, 'base'),
      ...(p.files.alpha ? { alpha: mediaUrl(p, 'alpha'), sound: mediaUrl(p, 'sound') } : {}),
    },
    sizes: { sticker: p.files.sticker?.size ?? 0, ...(p.files.alpha ? { alpha: p.files.alpha.size, sound: p.files.sound?.size ?? 0 } : {}) },
    captions: p.captions,
    repVersion: p.rep_version,
  };
}

// ───────────── identity ─────────────

async function identify(req: Request, t: Tx): Promise<Identity> {
  const g = readCookie(req, GUEST_COOKIE);
  const a = readCookie(req, ADMIN_COOKIE);
  let guest: string | null = null;
  let admin: string | null = null;
  if (g && g.length < 100) [{ id: guest }] = await t<{ id: string | null }[]>`select radda.guest_by_token(${sha256(g)}) as id`;
  if (a && a.length < 100) [{ id: admin }] = await t<{ id: string | null }[]>`select radda.admin_by_session(${sha256(a)}) as id`;
  return { guest, admin };
}

/** Identity for this request: verified with a throwaway anonymous transaction. */
const who = (req: Request) => asApi({ guest: null, admin: null }, (t) => identify(req, t));

/** A guest session, created only when the action needs one. */
async function ensureGuest(req: Request, id: Identity, set: string[]): Promise<Identity> {
  if (id.guest) return id;
  const actor = actorHash(req);
  const t0 = token();
  const guest = await asApi({ guest: null, admin: null }, async (t) => {
    if (!(await allow(t, `guest:${actor}`, limit('GUESTS_PER_DAY', 20), 86400))) fail(429, 'rate');
    const [{ id }] = await t<{ id: string }[]>`select radda.new_guest(${sha256(t0)}) as id`;
    return id;
  });
  set.push(cookie(req, GUEST_COOKIE, t0, 400 * 86400));
  return { ...id, guest };
}

// ───────────── validation ─────────────

// eslint-disable-next-line no-control-regex -- strips control and bidi-override characters from user text
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.normalize('NFC').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : '');

function cleanTags(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const t of v.slice(0, LIMITS.tagsMax)) {
    const s = str(t, LIMITS.tagMax).replace(/^#/, '');
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
const colour = (v: unknown) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : '#ffffff');
const slug = (v: unknown) => (typeof v === 'string' && /^[a-z0-9-]{1,30}$/.test(v) ? v : '');

function cleanCaptions(v: unknown): PublicCaption[] | null {
  if (v === null || v === undefined) return null;
  if (!Array.isArray(v) || v.length > LIMITS.captionsMax) fail(400, 'invalid');
  const out = (v as Record<string, unknown>[]).map((c) => ({
    text: str(c.text, LIMITS.captionTextMax),
    x: num(c.x, 0, 1),
    y: num(c.y, 0, 1),
    size: num(c.size, 0.03, 0.5),
    color: colour(c.color),
    strokeColor: colour(c.strokeColor),
    stroke: num(c.stroke, 0, 0.5),
    rotation: num(c.rotation, -180, 180),
    font: slug(c.font),
    bold: c.bold !== false,
    animIn: slug(c.animIn) || null,
  }));
  if (out.some((c) => !c.text)) fail(400, 'invalid');
  return out.length ? out : null;
}

function cleanUpload(body: unknown): UploadRequest & { title: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const consent = b.consent as Record<string, unknown> | undefined;
  // Explicit, current consent is required for every publication.
  if (!consent || consent.version !== CONSENT_VERSION || consent.rights !== true || consent.publicReuse !== true) fail(400, 'invalid');
  const clientKey = str(b.clientKey, 64);
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(clientKey)) fail(400, 'invalid');
  const category = (COMMUNITY_CATEGORIES as readonly string[]).includes(b.category as string) ? (b.category as CommunityCategory) : fail(400, 'invalid');
  const files = (b.files ?? {}) as Record<string, { size?: unknown; sha256?: unknown; type?: unknown }>;
  const want: UploadRequest['files'] = {};
  const MAX: Record<MediaKind, number> = { sticker: LIMITS.stickerBytes, base: LIMITS.stickerBytes, poster: LIMITS.posterBytes, alpha: LIMITS.alphaBytes, sound: LIMITS.soundBytes };
  for (const kind of MEDIA_KINDS) {
    const f = files[kind];
    if (!f) continue;
    const size = Number(f.size);
    const max = MAX[kind];
    if (!Number.isInteger(size) || size <= 0) fail(400, 'invalid');
    if (size > max) fail(413, 'too-large');
    if (typeof f.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256)) fail(400, 'invalid');
    want[kind] = { size, sha256: f.sha256 as string, type: str(f.type, 40) };
  }
  // Either an opaque MP4 sticker, or a transparent WebP (with its sound as a separate file); always a poster.
  if (!want.poster || !want.sticker === !want.alpha) fail(400, 'invalid');
  if (want.alpha && want.base) fail(400, 'invalid');
  if (want.sound && !want.alpha) fail(400, 'invalid');
  const captions = cleanCaptions(b.captions);
  if (captions && !want.base) fail(400, 'invalid');
  if (!captions && want.base) fail(400, 'invalid');
  const parent = b.parentPublicId === null || b.parentPublicId === undefined ? null : str(b.parentPublicId, 16);
  if (parent && !PUBLIC_ID_RE.test(parent)) fail(400, 'invalid');
  return {
    clientKey,
    title: str(b.title, LIMITS.titleMax),
    category,
    tags: cleanTags(b.tags),
    durationMs: Math.round(num(b.durationMs, 0, LIMITS.durationMs)),
    hasSound: b.hasSound === true,
    files: want,
    captions,
    parentPublicId: parent,
    consent: { version: CONSENT_VERSION, rights: true, publicReuse: true },
  };
}

const DEFAULT_TITLE: Record<CommunityCategory, string> = {
  funny: 'ملصق ضحك',
  reactions: 'ملصق ردّة',
  gaming: 'ملصق ألعاب',
  animals: 'ملصق حيوانات',
  celebration: 'ملصق مناسبات',
};

async function settings(t: Tx) {
  const rows = await t<{ key: string; value: boolean }[]>`select key, value from radda.settings`;
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { uploadsPaused: !!m.uploads_paused, reviewRequired: !!m.review_required };
}

async function readJson(req: Request, max = 16 * 1024): Promise<unknown> {
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > max) fail(413, 'too-large');
  const text = await req.text();
  if (text.length > max) fail(413, 'too-large');
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return fail(400, 'invalid');
  }
}

const cursorOf = (v: unknown, id: string) => Buffer.from(JSON.stringify([v, id])).toString('base64url');
function parseCursor(c: string | null): [string | number, string] | null {
  if (!c || c.length > 200) return null;
  try {
    const [v, id] = JSON.parse(Buffer.from(c, 'base64url').toString()) as [string | number, string];
    if (!/^[0-9a-f-]{36}$/.test(id)) return null;
    return [v, id];
  } catch {
    return null;
  }
}

// ───────────── handlers ─────────────

async function feed(req: Request, url: URL) {
  const id = await who(req);
  const sort = (['new', 'trending', 'used'] as const).find((s) => s === url.searchParams.get('sort')) ?? 'new';
  const cat = url.searchParams.get('cat');
  const q = normalizeSearch(url.searchParams.get('q') ?? '').slice(0, 60);
  const ids = (url.searchParams.get('ids') ?? '').split(',').filter((x) => PUBLIC_ID_RE.test(x)).slice(0, 100);
  const featured = url.searchParams.get('featured') === '1';
  const cur = parseCursor(url.searchParams.get('cursor'));
  const size = Math.min(48, Math.max(1, Number(url.searchParams.get('limit')) || LIMITS.pageSize));
  return asApi(id, async (t) => {
    const col = sort === 'new' ? 'p.published_at' : sort === 'used' ? 'p.uses' : 'p.trend_score';
    const where = [t`p.status = 'published'`];
    if (cat && (COMMUNITY_CATEGORIES as readonly string[]).includes(cat)) where.push(t`p.category = ${cat}`);
    for (const word of q.split(' ').filter(Boolean).slice(0, 5)) where.push(t`p.search_norm like ${'%' + word.replace(/[\\%_]/g, (m) => '\\' + m) + '%'}`);
    if (ids.length || url.searchParams.has('ids')) where.push(t`p.public_id = any(${ids})`);
    if (featured) where.push(t`p.featured_at is not null`);
    if (cur && !featured) {
      const v = sort === 'new' ? new Date(String(cur[0])) : Number(cur[0]);
      where.push(t`(${t.unsafe(col)}, p.id) < (${v as never}, ${cur[1]})`);
    }
    const cond = where.reduce((a, b) => t`${a} and ${b}`);
    const order = featured ? t`p.featured_at desc` : t`${t.unsafe(col)} desc, p.id desc`;
    const list = await t<(Post & { trend_score: number })[]>`
      select ${t.unsafe(POST_COLS)}, p.trend_score from radda.posts p left join radda.posts pp on pp.id = p.parent_id and pp.status = 'published'
      where ${cond} order by ${order} limit ${size + 1}`;
    const page = list.slice(0, size);
    const last = page[page.length - 1];
    const next =
      list.length > size && last && !featured
        ? cursorOf(sort === 'new' ? (last.published_at ?? last.created_at).toISOString() : sort === 'used' ? last.uses : last.trend_score, last.id)
        : null;
    return json({ posts: page.map(toPublic), next }, 200, { 'Cache-Control': 'public, max-age=15, s-maxage=30' });
  });
}

async function onePost(req: Request, pid: string) {
  const id = await who(req);
  return asApi(id, async (t) => {
    const [p] = await t<Post[]>`select ${t.unsafe(POST_COLS)} from radda.posts p left join radda.posts pp on pp.id = p.parent_id and pp.status = 'published' where p.public_id = ${pid}`;
    if (!p) fail(404, 'not-found');
    const mine = !!id.guest && p.owner_guest === id.guest;
    // Owners and moderators can preview a pending/hidden post; nobody else ever sees it.
    if (p.status !== 'published' && !mine && !id.admin) fail(404, 'not-found');
    let liked = false;
    if (id.guest) liked = (await t`select 1 from radda.likes where post_id = ${p.id} and guest_id = ${id.guest}`).length > 0;
    return json({ post: toPublic(p), status: p.status, mine, liked });
  });
}

async function media(req: Request, pid: string, kind: string, url: URL) {
  if (!(MEDIA_KINDS as string[]).includes(kind)) fail(404, 'not-found');
  const id = await who(req);
  const p = await asApi(id, async (t) => (await t<Post[]>`select p.id, p.public_id, p.status, p.owner_guest, p.files from radda.posts p where p.public_id = ${pid}`)[0]);
  if (!p || (p.status !== 'published' && !(id.guest && p.owner_guest === id.guest) && !id.admin)) fail(404, 'not-found');
  const f = p.files[kind];
  if (!f) fail(404, 'not-found');
  const obj = await storage().get(f.key);
  if (!obj) fail(404, 'not-found');
  const total = obj!.bytes.length;
  const headers: Record<string, string> = {
    'Content-Type': f.type,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    // Short, bounded caching: removal takes effect at the edge within a few minutes at most.
    'Cache-Control': p.status === 'published' ? 'public, max-age=60, s-maxage=300' : 'private, no-store',
    'Content-Disposition': url.searchParams.get('download') === '1' ? `attachment; filename="radda-${p.public_id}.${EXT[f.type] ?? 'bin'}"` : 'inline',
  };
  // Range support: Safari requires it to play video.
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');
  if (range) {
    let start = range[1] ? Number(range[1]) : total - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : total - 1;
    if (!range[1]) end = total - 1;
    start = Math.max(0, start);
    end = Math.min(total - 1, end);
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
    return new Response(obj!.bytes.slice(start, end + 1), { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': String(end - start + 1) } });
  }
  return new Response(obj!.bytes, { status: 200, headers: { ...headers, 'Content-Length': String(total) } });
}

async function like(req: Request, pid: string) {
  const body = (await readJson(req)) as { on?: unknown };
  const set: string[] = [];
  const id = await ensureGuest(req, await who(req), set);
  const actor = actorHash(req);
  const res = await asApi(id, async (t) => {
    if (!(await allow(t, `like:${actor}`, limit('LIKES_PER_HOUR', 120), 3600))) fail(429, 'rate');
    const [p] = await t<{ id: string }[]>`select id from radda.posts where public_id = ${pid} and status = 'published'`;
    if (!p) fail(404, 'not-found');
    if (body.on === false) await t`delete from radda.likes where post_id = ${p.id} and guest_id = ${id.guest}`;
    else await t`insert into radda.likes (post_id, guest_id, actor) values (${p.id}, ${id.guest}, ${actor}) on conflict do nothing`;
    await t`select radda.recount(${p.id})`;
    const [{ likes }] = await t<{ likes: number }[]>`select likes from radda.posts where id = ${p.id}`;
    return { liked: body.on !== false, likes };
  });
  return json(res, 200, set.length ? { 'Set-Cookie': set[0] } : {});
}

async function recordUseRoute(req: Request, pid: string) {
  const body = (await readJson(req)) as { kind?: unknown };
  const kind = ['download', 'remix', 'share'].includes(body.kind as string) ? (body.kind as string) : fail(400, 'invalid');
  const id = await who(req);
  const actor = id.guest ? `g:${id.guest}` : actorHash(req);
  await asApi(id, async (t) => {
    if (!(await allow(t, `use:${actorHash(req)}`, limit('USES_PER_HOUR', 200), 3600))) fail(429, 'rate');
    const [p] = await t<{ id: string }[]>`select id from radda.posts where public_id = ${pid} and status = 'published'`;
    if (!p) fail(404, 'not-found');
    const r = await t`insert into radda.uses (post_id, actor, kind) values (${p.id}, ${actor}, ${kind}) on conflict do nothing returning 1`;
    if (r.length) await t`select radda.recount(${p.id})`;
  });
  return json({ ok: true });
}

async function report(req: Request, pid: string) {
  const body = (await readJson(req, 4096)) as { reason?: unknown; details?: unknown };
  const reason = REPORT_REASONS.includes(body.reason as never) ? (body.reason as string) : fail(400, 'invalid');
  const details = str(body.details, LIMITS.reportDetailsMax);
  const id = await who(req);
  const actor = actorHash(req);
  await asApi(id, async (t) => {
    if (!(await allow(t, `report:${actor}`, limit('REPORTS_PER_DAY', 20), 86400))) fail(429, 'rate');
    if (!PUBLIC_ID_RE.test(pid)) fail(404, 'not-found');
    // Reports may concern a post the reporter can no longer see (e.g. already hidden): link if visible.
    const [p] = await t<{ id: string }[]>`select id from radda.posts where public_id = ${pid}`;
    await t`insert into radda.reports (post_id, public_id, reason, details, actor) values (${p?.id ?? null}, ${pid}, ${reason}, ${details}, ${actor})`;
  });
  return json({ ok: true });
}

// ───────────── publication ─────────────

async function quotaCheck(t: Tx, incoming: number) {
  const s = await settings(t);
  if (s.uploadsPaused) fail(503, 'paused');
  const [{ used }] = await t<{ used: string }[]>`select radda.storage_used() as used`;
  if (Number(used) + incoming > limit('STORAGE_QUOTA_MB', 800) * 1024 * 1024) fail(507, 'quota');
  const [{ n }] = await t<{ n: number }[]>`select radda.published_since(interval '1 day') as n`;
  if (n >= limit('GLOBAL_POSTS_PER_DAY', 500)) fail(507, 'quota');
  return s;
}

async function createUpload(req: Request) {
  const body = cleanUpload(await readJson(req));
  const set: string[] = [];
  const id = await ensureGuest(req, await who(req), set);
  const actor = actorHash(req);
  const state = await asApi(id, async (t) => {
    // Same client key = same attempt (retries and double taps never create a second post).
    const [existing] = await t<{ id: string; status: string; received: Record<string, true>; post_id: string | null }[]>`
      select id, status, received, post_id from radda.uploads where guest_id = ${id.guest} and client_key = ${body.clientKey}`;
    if (existing) return existing;
    const bytes = Object.values(body.files).reduce((n, f) => n + (f?.size ?? 0), 0);
    await quotaCheck(t, bytes);
    if (!(await allow(t, `up-g:${id.guest}`, limit('POSTS_PER_HOUR', 5), 3600))) fail(429, 'rate');
    if (!(await allow(t, `up-a:${actor}`, limit('POSTS_PER_DAY', 20), 86400))) fail(429, 'rate');
    const [u] = await t<{ id: string; status: string; received: Record<string, true>; post_id: string | null }[]>`
      insert into radda.uploads (guest_id, client_key, meta, expected)
      values (${id.guest}, ${body.clientKey}, ${t.json({ title: body.title, category: body.category, tags: body.tags, durationMs: body.durationMs, hasSound: body.hasSound, captions: body.captions, parentPublicId: body.parentPublicId } as never)}, ${t.json(body.files as never)})
      returning id, status, received, post_id`;
    return u;
  });
  return json(await uploadState(id, state.id), 200, set.length ? { 'Set-Cookie': set[0] } : {});
}

async function uploadState(id: Identity, uploadId: string) {
  return asApi(id, async (t) => {
    const [u] = await t<{ id: string; status: string; received: Record<string, true>; post_id: string | null }[]>`select id, status, received, post_id from radda.uploads where id = ${uploadId}`;
    if (!u) fail(404, 'not-found');
    let post;
    if (u.post_id) [post] = await t<{ public_id: string; status: string }[]>`select public_id, status from radda.posts where id = ${u.post_id}`;
    return { uploadId: u.id, status: u.status, received: Object.keys(u.received), ...(post ? { post: { publicId: post.public_id, status: post.status } } : {}) };
  });
}

const incomingKey = (uploadId: string, kind: string) => `incoming/${uploadId}/${kind}`;

async function putFile(req: Request, uploadId: string, kind: MediaKind) {
  const id = await who(req);
  if (!id.guest) fail(403, 'forbidden');
  const u = await asApi(id, async (t) => (await t<{ id: string; status: string; expected: UploadRequest['files'] }[]>`select id, status, expected from radda.uploads where id = ${uploadId}`)[0]);
  if (!u) fail(404, 'not-found');
  if (u.status !== 'open') fail(409, 'conflict');
  const want = u.expected[kind];
  if (!want) fail(400, 'invalid');
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len && len !== want!.size) fail(400, 'invalid');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length !== want!.size) fail(400, 'invalid');
  if (sha256Hex(bytes) !== want!.sha256) fail(400, 'invalid');
  // Kept private under incoming/ until validated at publish time.
  await storage().put(incomingKey(uploadId, kind), bytes, 'application/octet-stream');
  await asApi(id, (t) => t`update radda.uploads set received = received || ${t.json({ [kind]: true } as never)} where id = ${uploadId}`);
  return json(await uploadState(id, uploadId));
}

async function publish(req: Request, uploadId: string) {
  const id = await who(req);
  if (!id.guest) fail(403, 'forbidden');
  const u = await asApi(id, async (t) => (await t<{ id: string; status: string; meta: Record<string, unknown>; expected: UploadRequest['files']; received: Record<string, true>; post_id: string | null }[]>`select * from radda.uploads where id = ${uploadId}`)[0]);
  if (!u) fail(404, 'not-found');
  if (u.status === 'published' && u.post_id) {
    const s = await uploadState(id, uploadId);
    return json({ publicId: s.post!.publicId, status: s.post!.status, recoveryCode: null });
  }
  if (u.status !== 'open') fail(409, 'conflict');
  const kinds = Object.keys(u.expected) as MediaKind[];
  if (kinds.some((k) => !u.received[k])) fail(409, 'conflict');

  // Validate the real bytes, then copy them to their final private location.
  const files: Post['files'] = {};
  let durationMs = 0;
  let hasSound = false;
  let bytes = 0;
  for (const kind of kinds) {
    const obj = await storage().get(incomingKey(uploadId, kind));
    if (!obj || sha256Hex(obj.bytes) !== u.expected[kind]!.sha256) fail(409, 'conflict');
    let v;
    try {
      v = await validate(kind, obj!.bytes);
    } catch (e) {
      if (e instanceof MediaError) fail(422, 'invalid-media');
      throw e;
    }
    if (kind === 'sticker') {
      durationMs = v!.info!.durationMs;
      // A silent track is not "sound": the client measured the mix, the file must also carry audio.
      hasSound = v!.info!.hasSound && (u.meta as { hasSound?: boolean }).hasSound === true;
    } else if (kind === 'alpha' || kind === 'sound') {
      // A transparent post lasts as long as its animation or its sound, whichever is longer.
      durationMs = Math.max(durationMs, v!.info!.durationMs);
      if (kind === 'sound') hasSound = (u.meta as { hasSound?: boolean }).hasSound === true;
    }
    const key = `posts/${uploadId}/${kind}.${EXT[v!.type]}`;
    await storage().put(key, obj!.bytes, v!.type);
    files[kind] = { key, size: obj!.bytes.length, type: v!.type, sha: sha256Hex(obj!.bytes) };
    bytes += obj!.bytes.length;
  }

  const meta = u.meta as { title: string; category: CommunityCategory; tags: string[]; captions: PublicCaption[] | null; parentPublicId: string | null; durationMs?: number };
  // A still transparent sticker without sound has no duration of its own: the declared one, bounded.
  if (!durationMs) durationMs = Math.min(LIMITS.durationMs, Math.max(100, Math.round(Number(meta.durationMs) || 3000)));
  const repVersion = files.alpha ? REP_VERSION_ALPHA : REP_VERSION;
  const code = recoveryCode();
  const { salt, verifier } = await makeVerifier(code);
  const result = await asApi(id, async (t) => {
    const s = await quotaCheck(t, 0);
    let parentId: string | null = null;
    if (meta.parentPublicId) [{ id: parentId } = { id: null }] = await t<{ id: string | null }[]>`select id from radda.posts where public_id = ${meta.parentPublicId} and status = 'published'`;
    const title = meta.title || DEFAULT_TITLE[meta.category];
    const search = normalizeSearch([title, ...meta.tags].join(' '));
    const status = s.reviewRequired ? 'pending' : 'published';
    for (let attempt = 0; attempt < 5; attempt++) {
      const pid = publicId();
      try {
        const [p] = await t<{ id: string }[]>`
          insert into radda.posts (public_id, owner_guest, status, title, category, tags, search_norm, duration_ms, has_sound, files, bytes, captions, rep_version, parent_id,
                                   published_at, recovery_salt, recovery_verifier)
          values (${pid}, ${id.guest}, ${status}, ${title}, ${meta.category}, ${meta.tags}, ${search}, ${durationMs}, ${hasSound}, ${t.json(files as never)}, ${bytes},
                  ${meta.captions ? t.json(meta.captions as never) : null}, ${repVersion}, ${parentId}, ${status === 'published' ? new Date() : null}, ${salt}, ${verifier})
          returning id`;
        await t`update radda.uploads set status = 'published', post_id = ${p.id} where id = ${uploadId}`;
        return { publicId: pid, status };
      } catch (e) {
        if ((e as { code?: string }).code === '23505' && /public_id/.test(String((e as Error).message))) continue;
        throw e;
      }
    }
    return fail(500, 'unknown');
  });
  await storage().remove(kinds.map((k) => incomingKey(uploadId, k)));
  return json({ ...result, recoveryCode: code });
}

async function cancelUpload(req: Request, uploadId: string) {
  const id = await who(req);
  if (!id.guest) fail(403, 'forbidden');
  const u = await asApi(id, async (t) => (await t<{ status: string; expected: UploadRequest['files'] }[]>`update radda.uploads set status = 'cancelled' where id = ${uploadId} and status = 'open' returning status, expected`)[0]);
  if (u) await storage().remove(Object.keys(u.expected).map((k) => incomingKey(uploadId, k)));
  return json({ ok: true });
}

// ───────────── owner ─────────────

async function mine(req: Request) {
  const id = await who(req);
  if (!id.guest) return json({ posts: [] });
  return asApi(id, async (t) => {
    const rows = await t<Post[]>`select ${t.unsafe(POST_COLS)} from radda.posts p left join radda.posts pp on pp.id = p.parent_id and pp.status = 'published'
      where p.owner_guest = ${id.guest} order by p.created_at desc limit 200`;
    return json({ posts: rows.map((p) => ({ ...toPublic(p), status: p.status })) });
  });
}

async function ownerAction(req: Request, pid: string, action: 'unpublish' | 'republish' | 'delete' | 'recovery-code') {
  const id = await who(req);
  if (!id.guest) fail(403, 'forbidden');
  let remove: string[] = [];
  const out = await asApi(id, async (t) => {
    const [p] = await t<Post[]>`select p.id, p.status, p.files, p.owner_guest from radda.posts p where p.public_id = ${pid} and p.owner_guest = ${id.guest}`;
    if (!p) fail(404, 'not-found');
    if (action === 'delete') {
      await t`delete from radda.posts where id = ${p.id}`;
      remove = Object.values(p.files).map((f) => f.key);
      return { ok: true };
    }
    if (action === 'recovery-code') {
      const code = recoveryCode();
      const v = await makeVerifier(code);
      const [{ ok }] = await t<{ ok: boolean | null }[]>`select radda.recovery_set(${pid}, ${v.salt}, ${v.verifier}) as ok`;
      if (!ok) fail(404, 'not-found');
      return { recoveryCode: code };
    }
    if (!['published', 'pending', 'unpublished'].includes(p.status)) fail(409, 'conflict');
    const s = await settings(t);
    const next = action === 'unpublish' ? 'unpublished' : s.reviewRequired ? 'pending' : 'published';
    await t`update radda.posts set status = ${next}, status_changed_at = now(), published_at = case when ${next} = 'published' then coalesce(published_at, now()) else published_at end where id = ${p.id}`;
    return { status: next };
  });
  if (remove.length) await storage().remove(remove);
  return json(out);
}

async function recover(req: Request) {
  const body = (await readJson(req)) as { publicId?: unknown; code?: unknown };
  const pid = str(body.publicId, 16);
  const code = str(body.code, 40);
  if (!PUBLIC_ID_RE.test(pid) || code.length < 20) fail(400, 'invalid');
  const actor = actorHash(req);
  const set: string[] = [];
  let id = await who(req);
  const material = await asApi(id, async (t) => {
    if (!(await allow(t, `recover:${actor}`, limit('RECOVERY_PER_HOUR', 10), 3600))) fail(429, 'rate');
    return (await t<{ id: string; salt: string | null; verifier: string | null; blocked: boolean }[]>`select * from radda.recovery_material(${pid})`)[0];
  });
  // Same answer for "no such post" and "wrong code".
  if (!material || !material.salt || !material.verifier || material.blocked) fail(403, 'forbidden');
  if (!(await checkVerifier(code, material!.salt!, material!.verifier!))) {
    await asApi(id, (t) => t`select radda.recovery_failed(${material!.id})`);
    fail(403, 'forbidden');
  }
  id = await ensureGuest(req, id, set);
  await asApi(id, (t) => t`select radda.recovery_claim(${material!.id}, ${id.guest})`);
  return json({ ok: true, publicId: pid }, 200, set.length ? { 'Set-Cookie': set[0] } : {});
}

// ───────────── admin ─────────────

async function adminLogin(req: Request) {
  const body = (await readJson(req)) as { username?: unknown; password?: unknown };
  const user = str(body.username, 60).toLowerCase();
  const pw = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  const actor = actorHash(req);
  const row = await asApi({ guest: null, admin: null }, async (t) => {
    if (!(await allow(t, `admin-login:${actor}`, limit('ADMIN_LOGIN_PER_15MIN', 10), 900))) fail(429, 'rate');
    if (!(await allow(t, `admin-user:${user}`, limit('ADMIN_LOGIN_PER_15MIN', 10), 900))) fail(429, 'rate');
    return (await t<{ id: string; password_hash: string }[]>`select * from radda.admin_credentials(${user})`)[0];
  });
  // Constant work whether or not the user exists.
  const ok = await checkPassword(pw, row?.password_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  if (!row || !ok) fail(403, 'forbidden');
  const t0 = token();
  await asApi({ guest: null, admin: null }, (t) => t`select radda.admin_session_start(${row!.id}, ${sha256(t0)}, interval '12 hours')`);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, ADMIN_COOKIE, t0, 12 * 3600) });
}

async function adminLogout(req: Request) {
  const a = readCookie(req, ADMIN_COOKIE);
  if (a) await asApi({ guest: null, admin: null }, (t) => t`select radda.admin_session_end(${sha256(a)})`);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, ADMIN_COOKIE, '', 0) });
}

async function requireAdmin(req: Request): Promise<Identity> {
  const id = await who(req);
  if (!id.admin) fail(403, 'forbidden');
  return id;
}

async function adminGet(req: Request, url: URL, rest: string[]) {
  const id = await requireAdmin(req);
  return asApi(id, async (t) => {
    if (rest[0] === 'me') return json({ admin: true, settings: await settings(t) });
    if (rest[0] === 'reports') {
      const status = ['open', 'resolved', 'dismissed'].includes(url.searchParams.get('status') ?? '') ? url.searchParams.get('status')! : 'open';
      const rows = await t`select r.id, r.public_id, r.reason, r.details, r.status, r.created_at, p.status as post_status, p.title,
          (p.files -> 'alpha') is not null as transparent, (p.files -> 'sound') is not null as with_sound,
          (select count(*)::int from radda.reports r2 where r2.public_id = r.public_id) as total
        from radda.reports r left join radda.posts p on p.id = r.post_id where r.status = ${status} order by r.created_at asc limit 200`;
      return json({ reports: rows });
    }
    if (rest[0] === 'posts' && rest[2] === 'related') {
      const [p] = await t<{ id: string; parent_id: string | null }[]>`select id, parent_id from radda.posts where public_id = ${rest[1]}`;
      if (!p) fail(404, 'not-found');
      const rows = await t`select public_id, title, status, created_at from radda.posts where (parent_id = ${p.id} or id = ${p.parent_id} or (parent_id is not null and parent_id = ${p.parent_id})) and id <> ${p.id} limit 100`;
      return json({ related: rows });
    }
    if (rest[0] === 'posts') {
      const status = url.searchParams.get('status') ?? 'all';
      const q = normalizeSearch(url.searchParams.get('q') ?? '');
      const rows = await t<Post[]>`select ${t.unsafe(POST_COLS)} from radda.posts p left join radda.posts pp on pp.id = p.parent_id
        where (${status} = 'all' or p.status = ${status}) and (${q} = '' or p.search_norm like ${'%' + q + '%'} or p.public_id = ${q})
        order by p.created_at desc limit 200`;
      return json({ posts: rows.map((p) => ({ ...toPublic(p), status: p.status })) });
    }
    if (rest[0] === 'audit') return json({ audit: await t`select a.action, a.post_public_id, a.report_id, a.note, a.created_at, radda.admin_name(a.admin_id) as username from radda.audit a order by a.id desc limit 300` });
    return fail(404, 'not-found');
  });
}

async function adminPost(req: Request, rest: string[]) {
  const id = await requireAdmin(req);
  const body = (await readJson(req, 4096)) as { note?: unknown; uploadsPaused?: unknown; reviewRequired?: unknown };
  const note = str(body.note, 500);
  let remove: string[] = [];
  const out = await asApi(id, async (t) => {
    const audit = (action: string, pid: string | null, reportId: string | null = null) =>
      t`insert into radda.audit (admin_id, action, post_public_id, report_id, note) values (${id.admin}, ${action}, ${pid}, ${reportId}, ${note})`;
    if (rest[0] === 'settings') {
      if (typeof body.uploadsPaused === 'boolean') await t`update radda.settings set value = ${body.uploadsPaused} where key = 'uploads_paused'`;
      if (typeof body.reviewRequired === 'boolean') await t`update radda.settings set value = ${body.reviewRequired} where key = 'review_required'`;
      await audit(`settings:${JSON.stringify({ uploadsPaused: body.uploadsPaused, reviewRequired: body.reviewRequired })}`, null);
      return settings(t);
    }
    if (rest[0] === 'reports' && ['resolve', 'dismiss'].includes(rest[2])) {
      const r = await t`update radda.reports set status = ${rest[2] === 'resolve' ? 'resolved' : 'dismissed'}, resolved_at = now(), resolved_by = ${id.admin} where id = ${rest[1]} returning public_id`;
      if (!r.length) fail(404, 'not-found');
      await audit(`report:${rest[2]}`, r[0].public_id as string, rest[1]);
      return { ok: true };
    }
    if (rest[0] === 'posts') {
      const pid = rest[1];
      const action = rest[2];
      const [p] = await t<Post[]>`select p.id, p.status, p.files from radda.posts p where p.public_id = ${pid}`;
      if (!p) fail(404, 'not-found');
      if (action === 'hide') await t`update radda.posts set status = 'hidden', status_changed_at = now() where id = ${p.id}`;
      else if (action === 'restore' || action === 'approve') {
        if (p.status === 'removed') fail(409, 'conflict');
        await t`update radda.posts set status = 'published', status_changed_at = now(), published_at = coalesce(published_at, now()) where id = ${p.id}`;
      } else if (action === 'remove') {
        // Media is deleted immediately; the row stays (without files) for the audit trail.
        remove = Object.values(p.files).map((f) => f.key);
        await t`update radda.posts set status = 'removed', status_changed_at = now(), files = '{}'::jsonb, captions = null, featured_at = null where id = ${p.id}`;
      } else if (action === 'feature') await t`update radda.posts set featured_at = now() where id = ${p.id} and status = 'published'`;
      else if (action === 'unfeature') await t`update radda.posts set featured_at = null where id = ${p.id}`;
      else fail(404, 'not-found');
      await audit(`post:${action}`, pid);
      return { ok: true };
    }
    return fail(404, 'not-found');
  });
  if (remove.length) await storage().remove(remove);
  return json(out);
}

// ───────────── maintenance ─────────────

export async function cleanup(now = new Date()) {
  void now;
  const keys: string[] = [];
  const stats = await asOwner(async (t) => {
    // Abandoned publications (open > 24 h): their temporary files and any half-copied final files.
    const stale = await t<{ id: string; expected: Record<string, unknown> }[]>`
      update radda.uploads set status = 'cancelled' where status = 'open' and created_at < now() - interval '24 hours' returning id, expected`;
    for (const u of stale)
      for (const k of Object.keys(u.expected)) keys.push(`incoming/${u.id}/${k}`, ...['mp4', 'png', 'webp', 'jpg'].map((e) => `posts/${u.id}/${k}.${e}`));
    const cancelled = await t`select id, expected from radda.uploads where status = 'cancelled'`;
    for (const u of cancelled) for (const k of Object.keys(u.expected as object)) keys.push(`incoming/${u.id}/${k}`);
    await t`delete from radda.uploads where status = 'cancelled' and created_at < now() - interval '7 days'`;
    // Unpublished by their owner for 30 days: deleted with their media.
    const gone = await t<{ files: Post['files'] }[]>`delete from radda.posts where status = 'unpublished' and status_changed_at < now() - interval '30 days' returning files`;
    for (const g of gone) keys.push(...Object.values(g.files).map((f) => f.key));
    await t`delete from radda.posts where status = 'removed' and status_changed_at < now() - interval '90 days'`;
    await t`delete from radda.rate where at < now() - interval '2 days'`;
    await t`delete from radda.admin_sessions where expires_at < now()`;
    await t`delete from radda.guests g where last_seen_at < now() - interval '400 days' and not exists (select 1 from radda.posts p where p.owner_guest = g.id)`;
    const active = await t<{ id: string }[]>`select distinct post_id as id from radda.likes where created_at > now() - interval '8 days'
      union select distinct post_id from radda.uses where created_at > now() - interval '8 days'
      union select id from radda.posts where trend_score > 0`;
    for (const a of active) await t`select radda.recount(${a.id})`;
    return { stale: stale.length, deleted: gone.length, rescored: active.length };
  });
  // Removing keys that do not exist is harmless.
  for (let i = 0; i < keys.length; i += 100) await storage().remove(keys.slice(i, i + 100));
  return stats;
}

// ───────────── router ─────────────

function sameOrigin(req: Request) {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  return origin === new URL(req.url).origin;
}

export async function handle(req: Request): Promise<Response> {
  try {
    // Awaited here so every rejection from a route becomes a JSON error below.
    return await route(req);
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.code }, e.status);
    if ((e as { code?: string }).code === 'unavailable') return json({ error: 'unavailable' }, 503);
    // Only the error class is logged: never bodies, tokens or media.
    // Storage failures carry only a status and Supabase's short error text, so their message is kept.
    const c = (e as { code?: string })?.code ?? '';
    console.error('community api error', (e as Error)?.name ?? 'Error', c, c === 'storage' ? (e as Error).message : '');
    return json({ error: 'unknown' }, 500);
  }
}

async function route(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const method = req.method.toUpperCase();
  {
    if (parts[0] === 'cron' && parts[1] === 'cleanup') {
      const secret = process.env.CRON_SECRET;
      if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'forbidden' }, 401);
      if (!databaseUrl()) fail(503, 'unavailable');
      return json(await cleanup());
    }
    if (!databaseUrl()) {
      if (parts[0] === 'community' && parts[1] === 'status') return json({ available: false, uploadsPaused: true, reviewRequired: false, local: false });
      fail(503, 'unavailable');
    }
    if (method !== 'GET' && method !== 'HEAD') {
      if (req.headers.get('x-radda') !== '1' || !sameOrigin(req)) fail(403, 'forbidden');
    }
    if (parts[0] === 'community') {
      const [, a, b, c] = parts;
      if (method === 'GET' && a === 'status') {
        try {
          storage();
        } catch {
          return json({ available: false, uploadsPaused: true, reviewRequired: false, local: false });
        }
        const s = await asApi({ guest: null, admin: null }, settings);
        return json({ available: true, ...s, local: process.env.RADDA_LOCAL_BACKEND === '1' });
      }
      if (method === 'GET' && a === 'posts' && !b) return feed(req, url);
      if (method === 'GET' && a === 'posts' && b && !c) return onePost(req, b);
      if ((method === 'GET' || method === 'HEAD') && a === 'media' && b && c) return media(req, b, c, url);
      if (method === 'POST' && a === 'posts' && b && c === 'like') return like(req, b);
      if (method === 'POST' && a === 'posts' && b && c === 'use') return recordUseRoute(req, b);
      if (method === 'POST' && a === 'posts' && b && c === 'report') return report(req, b);
      if (method === 'POST' && a === 'posts' && b && (c === 'unpublish' || c === 'republish' || c === 'recovery-code')) return ownerAction(req, b, c);
      if (method === 'DELETE' && a === 'posts' && b && !c) return ownerAction(req, b, 'delete');
      if (method === 'GET' && a === 'mine') return mine(req);
      if (method === 'POST' && a === 'recover') return recover(req);
      if (a === 'uploads') {
        if (method === 'POST' && !b) return createUpload(req);
        if (b && !/^[0-9a-f-]{36}$/.test(b)) fail(404, 'not-found');
        if (method === 'GET' && b && !c) {
          const id = await who(req);
          if (!id.guest) fail(403, 'forbidden');
          return json(await uploadState(id, b));
        }
        if (method === 'PUT' && b && c && (MEDIA_KINDS as string[]).includes(c)) return putFile(req, b, c as MediaKind);
        if (method === 'POST' && b && c === 'publish') return publish(req, b);
        if (method === 'DELETE' && b && !c) return cancelUpload(req, b);
      }
    }
    if (parts[0] === 'admin') {
      const rest = parts.slice(1);
      if (method === 'POST' && rest[0] === 'login') return adminLogin(req);
      if (method === 'POST' && rest[0] === 'logout') return adminLogout(req);
      if (method === 'GET') return adminGet(req, url, rest);
      if (method === 'POST') return adminPost(req, rest);
    }
    // Local test helpers: only with RADDA_DEV_TOOLS=1 on the local PGlite backend (never in production,
    // where RADDA_LOCAL_BACKEND is not set).
    if (parts[0] === '_dev' && parts[1] === 'admin' && method === 'POST' && process.env.RADDA_DEV_TOOLS === '1' && process.env.RADDA_LOCAL_BACKEND === '1') {
      const body = (await req.json().catch(() => ({}))) as { username?: unknown; password?: unknown };
      const username = typeof body.username === 'string' && /^[a-z0-9_-]{3,32}$/.test(body.username) ? body.username : null;
      const password = typeof body.password === 'string' && body.password.length >= 12 ? body.password : null;
      if (!username || !password) return fail(400, 'invalid');
      const hash = await hashPassword(password);
      await asOwner((t) => t`insert into radda.admins (username, password_hash) values (${username}, ${hash}) on conflict (username) do update set password_hash = excluded.password_hash, disabled = false`);
      return json({ ok: true });
    }
    if (parts[0] === '_dev' && parts[1] === 'reset' && method === 'POST' && process.env.RADDA_DEV_TOOLS === '1' && process.env.RADDA_LOCAL_BACKEND === '1') {
      await asOwner((t) => t`truncate radda.likes, radda.uses, radda.reports, radda.audit, radda.uploads, radda.posts, radda.rate, radda.admin_sessions cascade`);
      await asOwner((t) => t`update radda.settings set value = false`);
      return json({ ok: true });
    }
    return fail(404, 'not-found');
  }
}
