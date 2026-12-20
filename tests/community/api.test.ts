// Shared-backend tests: real Postgres (PGlite over the wire protocol) with the production
// migrations and row-level security, real file validation and filesystem storage. Two (or more)
// `Client`s stand for separate browsers with their own cookies and addresses.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client, createAdmin, makeMedia, publish, sha, startEnv, type Env } from './helpers';
import { asApi, asOwner } from '../../server/db.ts';
import { cleanup } from '../../server/api.ts';
import type { FeedPage, PublicPost } from '../../src/lib/communityTypes.ts';

let env: Env;
let media: ReturnType<typeof makeMedia>;
let sticker: Uint8Array;
let poster: Uint8Array;

beforeAll(async () => {
  env = await startEnv();
  media = makeMedia(env.dir);
  sticker = media.sticker();
  poster = media.poster();
}, 120_000);

afterAll(async () => {
  await env?.stop();
});

const storedFiles = () => {
  const out: string[] = [];
  const walk = (d: string, rel: string) => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d, { withFileTypes: true })) {
      if (n.isDirectory()) walk(join(d, n.name), rel + n.name + '/');
      else if (!n.name.endsWith('.type')) out.push(rel + n.name);
    }
  };
  walk(join(env.dir, 'storage'), '');
  return out;
};

describe('community: browsing without an identity', () => {
  it('reports itself as available and local, and lists nothing yet', async () => {
    const b = new Client();
    const s = await b.json('GET', '/api/community/status');
    expect(s.body).toMatchObject({ available: true, uploadsPaused: false, local: true });
    const feed = await b.json<FeedPage>('GET', '/api/community/posts');
    expect(feed.body.posts).toEqual([]);
    // Browsing never creates a session.
    expect(b.cookies.size).toBe(0);
  });

  it('refuses mutations without the custom header or from another origin', async () => {
    const b = new Client();
    expect((await b.call('POST', '/api/community/uploads', {}, { 'x-radda': '0' })).status).toBe(403);
    expect((await b.call('POST', '/api/community/uploads', {}, { origin: 'https://evil.example' })).status).toBe(403);
  });
});

describe('community: publication, discovery and ownership', () => {
  const a = new Client('10.1.0.1');
  const b = new Client('10.2.0.2');
  let post: PublicPost;
  let recoveryCode = '';

  it('A publishes; the link exists only after the server confirms', async () => {
    const { created, published } = await publish(a, { sticker, poster }, { title: 'ضحكتني', tags: ['ضَحِك', 'قهقهة'] });
    expect(created.status).toBe(200);
    expect(published?.status).toBe(200);
    expect(published?.body.status).toBe('published');
    expect(published?.body.publicId).toMatch(/^[1-9A-HJ-NP-Za-km-z]{10}$/);
    recoveryCode = published!.body.recoveryCode!;
    expect(recoveryCode).toMatch(/^[1-9A-HJ-NP-Za-km-z]{5}(-[1-9A-HJ-NP-Za-km-z]{5}){3}$/);
    // Only a verifier is stored, never the code.
    const [row] = await asOwner((t) => t`select recovery_verifier, recovery_salt from radda.posts where public_id = ${published!.body.publicId}`);
    expect(String(row.recovery_verifier)).not.toContain(recoveryCode);
    // Temporary files are gone; only the final, validated files remain.
    expect(storedFiles().some((f) => f.startsWith('incoming/'))).toBe(false);
  });

  it('B (fresh session) finds it, sees no owner data and gets the exact bytes', async () => {
    const feed = await b.json<FeedPage>('GET', '/api/community/posts');
    expect(feed.body.posts).toHaveLength(1);
    post = feed.body.posts[0];
    expect(post.title).toBe('ضحكتني');
    expect(post.hasSound).toBe(true);
    expect(post.durationMs).toBeGreaterThan(1900);
    // Allowlisted projection: nothing about the owner, storage, reports or recovery.
    const raw = JSON.stringify(feed.body);
    for (const secret of ['owner', 'guest', 'recovery', 'key"', 'incoming', 'posts/', 'report']) expect(raw).not.toContain(secret);
    const one = await b.json<{ post: PublicPost; mine: boolean }>('GET', `/api/community/posts/${post.publicId}`);
    expect(one.body.mine).toBe(false);
    const file = await b.call('GET', post.media.sticker);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('video/mp4');
    expect(sha(new Uint8Array(await file.arrayBuffer()))).toBe(sha(sticker));
    // Range requests (Safari playback).
    const part = await b.call('GET', post.media.sticker, undefined, { range: 'bytes=0-99' });
    expect(part.status).toBe(206);
    expect((await part.arrayBuffer()).byteLength).toBe(100);
    expect(b.cookies.size).toBe(0);
  });

  it('searches Arabic with diacritics and letter variants, and English', async () => {
    for (const q of ['ضحكتني', 'ضَحِكتني', 'ضحك', 'قهقهه']) {
      const r = await b.json<FeedPage>('GET', `/api/community/posts?q=${encodeURIComponent(q)}`);
      expect(r.body.posts.map((p) => p.publicId), q).toEqual([post.publicId]);
    }
    const none = await b.json<FeedPage>('GET', `/api/community/posts?q=${encodeURIComponent('قطط')}`);
    expect(none.body.posts).toEqual([]);
    const cat = await b.json<FeedPage>('GET', '/api/community/posts?cat=animals');
    expect(cat.body.posts).toEqual([]);
  });

  it('likes are deduplicated server-side and need a session', async () => {
    const r1 = await b.json<{ likes: number }>('POST', `/api/community/posts/${post.publicId}/like`, { on: true });
    expect(r1.body.likes).toBe(1);
    expect(b.cookies.has('radda_guest')).toBe(true);
    const r2 = await b.json<{ likes: number }>('POST', `/api/community/posts/${post.publicId}/like`, { on: true });
    expect(r2.body.likes).toBe(1);
    const r3 = await b.json<{ likes: number }>('POST', `/api/community/posts/${post.publicId}/like`, { on: false });
    expect(r3.body.likes).toBe(0);
  });

  it('a use counts once per person per kind per day', async () => {
    for (let i = 0; i < 3; i++) await b.json('POST', `/api/community/posts/${post.publicId}/use`, { kind: 'download' });
    const r = await b.json<{ post: PublicPost }>('GET', `/api/community/posts/${post.publicId}`);
    expect(r.body.post.uses).toBe(1);
    const bad = await b.json('POST', `/api/community/posts/${post.publicId}/use`, { kind: 'installed' });
    expect(bad.status).toBe(400);
  });

  it('B cannot unpublish, delete or reset recovery of A’s post, nor read uploads', async () => {
    for (const [m, p] of [
      ['POST', `/api/community/posts/${post.publicId}/unpublish`],
      ['POST', `/api/community/posts/${post.publicId}/recovery-code`],
      ['DELETE', `/api/community/posts/${post.publicId}`],
    ] as const) {
      const r = await b.json(m, p, {});
      expect([403, 404], `${m} ${p}`).toContain(r.status);
    }
    const mine = await b.json<{ posts: unknown[] }>('GET', '/api/community/mine');
    expect(mine.body.posts).toEqual([]);
    // Even direct SQL as the API role with B's identity cannot change A's row (RLS).
    const [bGuest] = await asOwner((t) => t`select id from radda.guests order by created_at desc limit 1`);
    // Columns the API never changes are not writable at all…
    await expect(asApi({ guest: bGuest.id as string, admin: null }, (t) => t`update radda.posts set title = 'hacked' where public_id = ${post.publicId}`)).rejects.toThrow(/permission denied/);
    // …and row-level security hides A's row from B's status changes.
    const changed = await asApi({ guest: bGuest.id as string, admin: null }, (t) => t`update radda.posts set status = 'unpublished' where public_id = ${post.publicId} returning id`);
    expect(changed).toHaveLength(0);
    // Owners cannot swap a post's files to someone else's (only moderators may).
    const [aGuest] = await asOwner((t) => t`select owner_guest from radda.posts where public_id = ${post.publicId}`);
    await expect(asApi({ guest: aGuest.owner_guest as string, admin: null }, (t) => t`update radda.posts set files = '{}'::jsonb where public_id = ${post.publicId}`)).rejects.toThrow();
    const reports = await asApi({ guest: bGuest.id as string, admin: null }, (t) => t`select * from radda.reports`);
    expect(reports).toHaveLength(0);
    await expect(asApi({ guest: bGuest.id as string, admin: null }, (t) => t`select recovery_verifier from radda.posts`)).rejects.toThrow();
  });

  it('B cannot use admin endpoints', async () => {
    for (const p of ['/api/admin/me', '/api/admin/reports', '/api/admin/posts', '/api/admin/audit']) expect((await b.call('GET', p)).status).toBe(403);
    expect((await b.call('POST', `/api/admin/posts/${post.publicId}/hide`, {})).status).toBe(403);
    expect((await b.call('POST', '/api/admin/settings', { uploadsPaused: true })).status).toBe(403);
  });

  it('A sees it under "my posts", unpublishes (link stops working) and republishes', async () => {
    const mine = await a.json<{ posts: { publicId: string; status: string }[] }>('GET', '/api/community/mine');
    expect(mine.body.posts.map((p) => [p.publicId, p.status])).toEqual([[post.publicId, 'published']]);
    expect((await a.json('POST', `/api/community/posts/${post.publicId}/unpublish`, {})).body).toEqual({ status: 'unpublished' });
    expect((await b.call('GET', `/api/community/posts/${post.publicId}`)).status).toBe(404);
    expect((await b.call('GET', post.media.sticker)).status).toBe(404);
    expect((await b.json<FeedPage>('GET', '/api/community/posts')).body.posts).toEqual([]);
    // The owner can still preview it.
    expect((await a.call('GET', post.media.sticker)).status).toBe(200);
    expect((await a.json('POST', `/api/community/posts/${post.publicId}/republish`, {})).body).toEqual({ status: 'published' });
    expect((await b.call('GET', post.media.sticker)).status).toBe(200);
  });

  it('lost session: the recovery code moves ownership; wrong codes are limited', async () => {
    const lost = new Client('10.1.0.9');
    const wrong = await lost.json('POST', '/api/community/recover', { publicId: post.publicId, code: 'AAAAA-AAAAA-AAAAA-AAAAA' });
    expect(wrong.status).toBe(403);
    const ok = await lost.json('POST', '/api/community/recover', { publicId: post.publicId, code: recoveryCode });
    expect(ok.status).toBe(200);
    const mine = await lost.json<{ posts: { publicId: string }[] }>('GET', '/api/community/mine');
    expect(mine.body.posts.map((p) => p.publicId)).toEqual([post.publicId]);
    // The old session no longer owns it.
    expect((await a.json<{ posts: unknown[] }>('GET', '/api/community/mine')).body.posts).toEqual([]);
    // Brute force is cut off.
    const attacker = new Client('10.9.9.9');
    const codes = [];
    for (let i = 0; i < 12; i++) codes.push((await attacker.json('POST', '/api/community/recover', { publicId: post.publicId, code: `BBBBB-BBBBB-BBBBB-BBBB${i % 10}` })).status);
    expect(codes.slice(-2)).toEqual([429, 429]);
  });

  it('reports are confidential; a moderator hides, restores and removes; everything is audited', async () => {
    const r = await b.json('POST', `/api/community/posts/${post.publicId}/report`, { reason: 'privacy', details: 'وجه صديقي بدون إذنه' });
    expect(r.status).toBe(200);
    await createAdmin('mod', 'a long test password 123');
    const mod = new Client('10.5.5.5');
    expect((await mod.json('POST', '/api/admin/login', { username: 'mod', password: 'wrong' })).status).toBe(403);
    expect((await mod.json('POST', '/api/admin/login', { username: 'mod', password: 'a long test password 123' })).status).toBe(200);
    const q = await mod.json<{ reports: { id: string; public_id: string; reason: string; details: string }[] }>('GET', '/api/admin/reports');
    expect(q.body.reports).toHaveLength(1);
    expect(q.body.reports[0]).toMatchObject({ public_id: post.publicId, reason: 'privacy' });
    expect(JSON.stringify(q.body)).not.toContain('actor');

    expect((await mod.json('POST', `/api/admin/posts/${post.publicId}/hide`, { note: 'checking' })).status).toBe(200);
    expect((await b.call('GET', post.media.sticker)).status).toBe(404);
    expect((await b.call('GET', `/api/community/posts/${post.publicId}`)).status).toBe(404);
    // The owner cannot undo a moderator's decision.
    const owner = await asOwner((t) => t`select owner_guest from radda.posts where public_id = ${post.publicId}`);
    const undo = await asApi({ guest: owner[0].owner_guest as string, admin: null }, (t) => t`update radda.posts set status = 'published' where public_id = ${post.publicId} returning id`);
    expect(undo).toHaveLength(0);

    expect((await mod.json('POST', `/api/admin/posts/${post.publicId}/restore`, {})).status).toBe(200);
    expect((await b.call('GET', post.media.sticker)).status).toBe(200);
    expect((await mod.json('POST', `/api/admin/reports/${q.body.reports[0].id}/resolve`, {})).status).toBe(200);

    const before = storedFiles().filter((f) => f.startsWith('posts/')).length;
    expect((await mod.json('POST', `/api/admin/posts/${post.publicId}/remove`, { note: 'privacy' })).status).toBe(200);
    expect(storedFiles().filter((f) => f.startsWith('posts/')).length).toBe(before - 2);
    expect((await b.call('GET', post.media.sticker)).status).toBe(404);
    const audit = await mod.json<{ audit: { action: string }[] }>('GET', '/api/admin/audit');
    expect(audit.body.audit.map((x) => x.action)).toEqual(['post:remove', 'report:resolve', 'post:restore', 'post:hide']);
    expect((await mod.json('POST', '/api/admin/logout', {})).status).toBe(200);
    expect((await mod.call('GET', '/api/admin/me')).status).toBe(403);
  });
});

describe('community: validation, duplicates and limits', () => {
  it('a retried publication (same client key) never creates a second post', async () => {
    const c = new Client('10.3.0.1');
    const key = 'retry-key-000000000001';
    const first = await publish(c, { sticker, poster }, { key });
    const again = await publish(c, { sticker, poster }, { key });
    expect(first.published?.status).toBe(200);
    expect(again.published?.body.publicId).toBe(first.published?.body.publicId);
    const [{ n }] = await asOwner((t) => t`select count(*)::int as n from radda.posts where title = 'ضحكتني' and status = 'published'`);
    expect(n).toBe(1);
  });

  it('rejects publication without consent, bad media and wrong hashes; keeps nothing', async () => {
    const c = new Client('10.3.0.2');
    const noConsent = await c.json('POST', '/api/community/uploads', { clientKey: 'k'.repeat(20), category: 'funny', files: {}, consent: { version: 1, rights: false, publicReuse: true } });
    expect(noConsent.status).toBe(400);
    for (const [name, file] of [
      ['too long', media.tooLong()],
      ['not square', media.notSquare()],
      ['script disguised as mp4', new TextEncoder().encode('<script>alert(1)</script>'.padEnd(200, ' '))],
    ] as const) {
      const r = await publish(c, { sticker: file, poster });
      expect(r.published?.status, name).toBe(422);
    }
    const bigPoster = await publish(c, { sticker, poster: media.bigPoster() });
    expect([413, 422]).toContain(bigPoster.published?.status ?? bigPoster.created.status);
    // Declared hash does not match the bytes.
    const created = await c.json<{ uploadId: string }>('POST', '/api/community/uploads', {
      clientKey: 'hash-mismatch-0000001', category: 'funny', title: '', tags: [], durationMs: 1000, hasSound: true,
      files: { sticker: { size: sticker.length, sha256: '0'.repeat(64), type: 'video/mp4' }, poster: { size: poster.length, sha256: sha(poster), type: 'image/webp' } },
      captions: null, parentPublicId: null, consent: { version: 1, rights: true, publicReuse: true },
    });
    expect((await c.json('PUT', `/api/community/uploads/${created.body.uploadId}/sticker`, sticker)).status).toBe(400);
    // Nothing invalid became public.
    const feed = await c.json<FeedPage>('GET', '/api/community/posts');
    expect(feed.body.posts.every((p) => p.title === 'ضحكتني')).toBe(true);
  });

  it('a silent sticker is accepted and marked as having no sound; PNG posters are fine', async () => {
    const c = new Client('10.3.0.3');
    const r = await publish(c, { sticker: media.silent(), poster: media.posterPng() }, { title: '', category: 'reactions' });
    expect(r.published?.status).toBe(200);
    const one = await c.json<{ post: PublicPost }>('GET', `/api/community/posts/${r.published!.body.publicId}`);
    expect(one.body.post.hasSound).toBe(false);
    expect(one.body.post.title).toBe('ملصق ردّة'); // generic title when none was given
  });

  it('the publishing limit is enforced per session; paused uploads keep browsing working', async () => {
    const c = new Client('10.3.0.4');
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await publish(c, { sticker, poster })).published?.status ?? (await Promise.resolve(0)));
    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    const sixth = await publish(c, { sticker, poster });
    expect(sixth.created.status).toBe(429);

    await asOwner((t) => t`update radda.settings set value = true where key = 'uploads_paused'`);
    const paused = await publish(new Client('10.3.0.5'), { sticker, poster });
    expect(paused.created.status).toBe(503);
    expect((await c.json<{ uploadsPaused: boolean }>('GET', '/api/community/status')).body.uploadsPaused).toBe(true);
    expect((await c.json('GET', '/api/community/posts')).status).toBe(200);
    await asOwner((t) => t`update radda.settings set value = false where key = 'uploads_paused'`);
  });

  it('pre-publication review keeps new posts pending and invisible until approved', async () => {
    await asOwner((t) => t`update radda.settings set value = true where key = 'review_required'`);
    const c = new Client('10.3.0.6');
    const r = await publish(c, { sticker, poster }, { title: 'بانتظار المراجعة' });
    expect(r.published?.body.status).toBe('pending');
    const pid = r.published!.body.publicId;
    const other = new Client('10.3.0.7');
    expect((await other.call('GET', `/api/community/posts/${pid}`)).status).toBe(404);
    expect((await c.call('GET', `/api/community/posts/${pid}`)).status).toBe(200);
    await asOwner((t) => t`update radda.settings set value = false where key = 'review_required'`);
  });

  it('remix keeps its own id and links to a public parent only while it is public', async () => {
    const c = new Client('10.3.0.8');
    const parent = (await publish(c, { sticker, poster }, { title: 'الأصل' })).published!.body.publicId;
    const remixer = new Client('10.3.0.9');
    const child = (await publish(remixer, { sticker: media.sticker(2, 880), poster }, { title: 'نسختي', parentPublicId: parent })).published!.body.publicId;
    expect(child).not.toBe(parent);
    let p = (await remixer.json<{ post: PublicPost }>('GET', `/api/community/posts/${child}`)).body.post;
    expect(p.parent).toEqual({ publicId: parent, title: 'الأصل' });
    await c.json('POST', `/api/community/posts/${parent}/unpublish`, {});
    p = (await remixer.json<{ post: PublicPost }>('GET', `/api/community/posts/${child}`)).body.post;
    expect(p.parent).toBeNull();
    // The parent's owner cannot touch the remix.
    expect((await c.json('DELETE', `/api/community/posts/${child}`)).status).toBe(404);
  });

  it('owner deletion removes the row and the files at once', async () => {
    const c = new Client('10.4.0.1');
    const pid = (await publish(c, { sticker, poster }, { title: 'للحذف' })).published!.body.publicId;
    const [{ files }] = await asOwner((t) => t`select files from radda.posts where public_id = ${pid}`);
    const keys = Object.values(files as Record<string, { key: string }>).map((f) => f.key);
    expect(keys.every((k) => storedFiles().includes(k))).toBe(true);
    expect((await c.json('DELETE', `/api/community/posts/${pid}`)).status).toBe(200);
    expect(keys.some((k) => storedFiles().includes(k))).toBe(false);
    expect((await c.call('GET', `/api/community/posts/${pid}`)).status).toBe(404);
  });

  it('cleanup job needs the cron secret and removes abandoned uploads', async () => {
    const c = new Client('10.4.0.2');
    const created = await c.json<{ uploadId: string }>('POST', '/api/community/uploads', {
      clientKey: 'abandoned-0000000001', category: 'funny', title: '', tags: [], durationMs: 1000, hasSound: true,
      files: { sticker: { size: sticker.length, sha256: sha(sticker), type: 'video/mp4' }, poster: { size: poster.length, sha256: sha(poster), type: 'image/webp' } },
      captions: null, parentPublicId: null, consent: { version: 1, rights: true, publicReuse: true },
    });
    await c.json('PUT', `/api/community/uploads/${created.body.uploadId}/sticker`, sticker);
    expect(storedFiles()).toContain(`incoming/${created.body.uploadId}/sticker`);
    expect((await c.call('GET', '/api/cron/cleanup')).status).toBe(401);
    await asOwner((t) => t`update radda.uploads set created_at = now() - interval '2 days' where id = ${created.body.uploadId}`);
    const stats = await cleanup();
    expect(stats.stale).toBeGreaterThanOrEqual(1);
    expect(storedFiles()).not.toContain(`incoming/${created.body.uploadId}/sticker`);
    const ok = await c.call('GET', '/api/cron/cleanup', undefined, { authorization: 'Bearer test-cron-secret' });
    expect(ok.status).toBe(200);
  });
});
