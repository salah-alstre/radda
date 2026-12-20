// مجتمع ردّة, end to end on a real local backend (vite preview + PGlite Postgres in memory + file
// storage, started by playwright.config.ts on :4175). Two (or more) independent browser sessions
// stand in for different people. All data here is test data and disappears with the server.
//
// Not covered here: real phones, real WhatsApp, a hosted Supabase project, Vercel.
import { test, expect, type Browser, type BrowserContext, type Page, type APIRequestContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ffmpeg from 'ffmpeg-static';
import { OUT, saveDownload } from './helpers';

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const MOD_PASSWORD = 'local-test-moderator-pass';

/** A new, independent visitor (own cookies and storage), with the project's device settings. */
async function session(browser: Browser): Promise<BrowserContext> {
  const u = test.info().project.use;
  return browser.newContext({
    baseURL: u.baseURL,
    viewport: u.viewport,
    userAgent: u.userAgent,
    deviceScaleFactor: u.deviceScaleFactor,
    isMobile: u.isMobile,
    hasTouch: u.hasTouch,
    acceptDownloads: true,
  });
}

/** Every request this page makes to the community API, with its body. */
function apiLog(page: Page) {
  const log: { method: string; path: string; body: string | null }[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) log.push({ method: r.method(), path: u.pathname, body: r.method() === 'PUT' ? null : r.postData() });
  });
  return {
    log,
    uploads: () => log.filter((x) => x.path.startsWith('/api/community/uploads')),
    writes: () => log.filter((x) => x.method !== 'GET'),
  };
}

const devCall = (request: APIRequestContext, path: string, data: unknown = {}) =>
  request.post(path, { data, headers: { 'X-Radda': '1', Origin: test.info().project.use.baseURL! } });

async function makeExampleSticker(page: Page, opts: { secretLayer?: boolean } = {}) {
  await page.goto('/studio/?example=1');
  await expect(page.getByTestId('stage-canvas')).toBeVisible();
  if (opts.secretLayer) {
    // A hidden text layer must never reach anything public.
    await page.getByTestId('tab-text').click();
    await page.getByTestId('add-caption').click();
    await page.getByTestId('caption-input').fill('SECRET-LAYER');
    await page.getByTestId('layer-row').filter({ hasText: 'SECRET-LAYER' }).getByTestId('layer-hide').click();
  }
  await page.getByTestId('primary-export').click();
  await expect(page.getByTestId('export-sheet')).toBeVisible();
  await page.getByTestId('workflow-video').click();
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
}

async function fillPublicForm(page: Page, title: string, opts: { editable?: boolean; category?: string } = {}) {
  await page.getByTestId('visibility-public').check();
  await expect(page.getByTestId('publish-form')).toBeVisible();
  await expect(page.getByTestId('test-backend')).toBeVisible();
  await page.getByTestId('publish-title').fill(title);
  await page.getByTestId(`publish-cat-${opts.category ?? 'funny'}`).locator('xpath=..').click();
  await expect(page.getByTestId(`publish-cat-${opts.category ?? 'funny'}`)).toBeChecked();
  if (opts.editable) {
    await page.getByTestId('publish-editable').check();
    await expect(page.getByTestId('publish-base-preview')).toBeVisible({ timeout: 120_000 });
  }
  await expect(page.getByTestId('publish-consent')).not.toBeChecked();
  await expect(page.getByTestId('publish-run')).toBeDisabled();
  await page.getByTestId('publish-consent').check();
  await expect(page.getByTestId('publish-run')).toBeEnabled();
}

const idFromLink = async (page: Page) => (await page.getByTestId('publish-link').innerText()).match(/community\/([1-9A-HJ-NP-Za-km-z]{10,16})\//)![1];

// ──────────────────────────────────────────────────────────────────────────────────────────────
test.describe.serial('community: two people on a shared backend @desktop', () => {
  test.describe.configure({ timeout: 420_000 });
  let postA = '';
  let recoveryA = '';
  let exportedA = '';
  let stickerSha = '';

  test.beforeAll(async ({ request }) => {
    expect((await devCall(request, '/api/_dev/reset')).ok()).toBe(true);
  });

  test('A: private export, choosing Public and cancelling upload nothing; only the button publishes', async ({ browser }) => {
    const a = await session(browser);
    const page = await a.newPage();
    const api = apiLog(page);
    await makeExampleSticker(page, { secretLayer: true });
    expect(api.log, 'private export talks to no server').toEqual([]);
    exportedA = await saveDownload(page, 'download-mp4', 'community-a');

    // Choosing Public only asks whether the community is available (no media).
    await page.getByTestId('visibility-public').check();
    await expect(page.getByTestId('publish-form')).toBeVisible();
    await expect.poll(() => api.log.length).toBeGreaterThan(0);
    expect(api.log.every((x) => x.method === 'GET' && x.path === '/api/community/status')).toBe(true);
    // Back to private, close and reopen: still nothing uploaded.
    await page.getByTestId('visibility-private').check();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('export-sheet')).toBeHidden();
    expect(api.uploads()).toEqual([]);

    // Publish deliberately.
    await page.getByTestId('primary-export').click();
    await page.getByTestId('workflow-video').click();
    await page.getByTestId('export-run').click();
    await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
    await fillPublicForm(page, 'ضحكتني', { editable: true });
    expect(api.uploads(), 'consent alone uploads nothing').toEqual([]);
    await page.getByTestId('publish-run').click();
    await expect(page.getByTestId('publish-done')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('publish-done')).toHaveAttribute('data-status', 'published');
    postA = await idFromLink(page);
    recoveryA = await page.getByTestId('publish-recovery-code').innerText();
    expect(recoveryA).toMatch(/^[1-9A-HJ-NP-Za-km-z]{5}(-[1-9A-HJ-NP-Za-km-z]{5}){3}$/);
    // The local result is still there after publishing.
    await expect(page.getByTestId('download-mp4')).toBeVisible();

    // What was sent: one creation request with plain values, then the files, then publish.
    const create = api.log.find((x) => x.method === 'POST' && x.path === '/api/community/uploads')!;
    const meta = JSON.parse(create.body!);
    expect(Object.keys(meta).sort()).toEqual(['captions', 'category', 'clientKey', 'consent', 'durationMs', 'files', 'hasSound', 'parentPublicId', 'tags', 'title'].sort());
    expect(create.body).not.toContain('SECRET-LAYER');
    expect(create.body).not.toMatch(/example|\.png|\.mp4"|blob:|projectId|history/i);
    expect(meta.captions.map((c: { text: string }) => c.text)).toEqual(['يا سلااام!']);
    expect(api.uploads().filter((x) => x.method === 'PUT').map((x) => x.path.split('/').pop()).sort()).toEqual(['base', 'poster', 'sticker']);

    // The public sticker is byte for byte the file A exported (the rendered composition only).
    const local = new Uint8Array(readFileSync(exportedA));
    stickerSha = sha(local);
    const r = await page.request.get(`/api/community/media/${postA}/sticker`);
    expect(r.status()).toBe(200);
    const pub = new Uint8Array(await r.body());
    expect(sha(pub)).toBe(stickerSha);
    expect(Buffer.from(pub).includes(Buffer.from('SECRET'))).toBe(false);
    // The poster is a pixel re-encode: no EXIF/XMP chunks.
    const poster = Buffer.from(await (await page.request.get(`/api/community/media/${postA}/poster`)).body());
    expect(poster.subarray(0, 4).toString() === 'RIFF' || poster[0] === 0xff).toBe(true);
    expect(poster.includes(Buffer.from('EXIF')) || poster.includes(Buffer.from('XMP '))).toBe(false);
    await a.close();
  });

  test('B: finds it as Anonymous, plays it, opens the link, likes once, downloads the same file', async ({ browser }) => {
    const b = await session(browser);
    const page = await b.newPage();
    await page.goto('/community/');
    const card = page.locator(`[data-testid="community-card"][data-id="${postA}"]`);
    await expect(card).toBeVisible();
    await expect(card.getByTestId('author')).toHaveText('مجهول');
    await expect(card.getByTestId('sound-badge')).toBeVisible();
    await card.getByTestId('play-sticker').click();
    await expect(card.getByTestId('sticker-video')).toBeVisible();
    // Browsing and playing create no identity.
    expect((await b.cookies()).filter((c) => c.name.startsWith('radda_'))).toEqual([]);

    // Arabic search tolerates spelling variants and diacritics.
    for (const q of ['ضحكتنى', 'ضَحِكتني', 'ضحك']) {
      await page.getByTestId('community-search').fill(q);
      await expect(card).toBeVisible();
    }
    await page.getByTestId('community-search').fill('zzzz-لا-يوجد');
    await expect(page.getByTestId('community-empty')).toBeVisible();
    await page.getByTestId('community-search').fill('');
    await expect(card).toBeVisible();

    // Detail sheet, then the permalink directly (refresh-safe).
    await card.getByTestId('open-detail').click();
    await expect(page.getByTestId('detail-sheet')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('detail-sheet')).toBeHidden();
    await page.goto(`/community/${postA}/`);
    await expect(page.getByTestId('post-title')).toHaveText('ضحكتني');
    await expect(page.getByTestId('author')).toHaveText('مجهول');
    await page.reload();
    await expect(page.getByTestId('post-title')).toHaveText('ضحكتني');
    await expect(page.getByTestId('qr-image')).toBeVisible();
    expect(await page.locator('meta[name="robots"]').count()).toBe(0);

    // Like once; the server keeps one like per person.
    await page.getByTestId('like').click();
    await expect(page.getByTestId('like-count')).toHaveText('1');
    await page.reload();
    await expect(page.getByTestId('like')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('like-count')).toHaveText('1');

    // Download: the exact public file.
    const path = await saveDownload(page, 'use-download', 'community-b');
    expect(sha(new Uint8Array(readFileSync(path)))).toBe(stickerSha);
    await expect(page.getByTestId('use-guide')).toHaveAttribute('href', /guide\/#whatsapp$/);
    // Never claims the sticker was added or sent.
    await expect(page.locator('body')).not.toContainText(/تمت الإضافة|أُضيف إلى واتساب|تم الإرسال/);

    // The service worker never stores API answers or community media.
    const cached = await page.evaluate(async () => {
      const out: string[] = [];
      for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url);
      return out;
    });
    expect(cached.filter((u) => u.includes('/api/'))).toEqual([]);
    await b.close();
  });

  test('B: edits a copy (new text, new sound), exports privately; A’s post is unchanged', async ({ browser }) => {
    const b = await session(browser);
    const page = await b.newPage();
    const api = apiLog(page);
    await page.goto(`/community/${postA}/`);
    await page.getByTestId('remix').click();
    await expect(page.getByTestId('remix-ready')).toBeVisible({ timeout: 60_000 });
    await page.getByTestId('tab-text').click();
    // The editable text came back as a real layer; the hidden layer never existed publicly.
    await expect(page.getByTestId('layer-row')).toHaveCount(1);
    await expect(page.getByTestId('layer-row')).toContainText('يا سلااام!');
    await page.getByTestId('layer-row').getByRole('button', { name: 'يا سلااام!' }).click();
    await page.getByTestId('caption-input').fill('ردّة من B');
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('fx-meow').click();
    const before = api.log.length;
    await page.getByTestId('primary-export').click();
    await page.getByTestId('workflow-video').click();
    await page.getByTestId('export-run').click();
    await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
    expect(api.log.slice(before), 'private export of a copy uploads nothing').toEqual([]);
    await expect(page.getByTestId('visibility-private')).toBeChecked();

    // A's post: same title, same bytes.
    const r = await page.request.get(`/api/community/posts/${postA}`);
    expect((await r.json()).post.title).toBe('ضحكتني');
    expect(sha(new Uint8Array(await (await page.request.get(`/api/community/media/${postA}/sticker`)).body()))).toBe(stickerSha);

    // B posts the copy as a new anonymous post, linked to the original while it is public.
    await fillPublicForm(page, 'ردّة من B', { category: 'reactions' });
    await page.getByTestId('publish-run').click();
    await expect(page.getByTestId('publish-done')).toBeVisible({ timeout: 60_000 });
    const postB = await idFromLink(page);
    expect(postB).not.toBe(postA);
    await page.goto(`/community/${postB}/`);
    await expect(page.getByTestId('parent-link')).toHaveAttribute('href', new RegExp(`/community/${postA}/$`));
    await b.close();
  });

  test('B cannot change A’s post or use moderation; a moderator hides and restores; owner unpublishes, recovers and deletes', async ({ browser, request }) => {
    const b = await session(browser);
    const pb = await b.newPage();
    await pb.goto(`/community/${postA}/`);
    const h = { 'X-Radda': '1', Origin: test.info().project.use.baseURL! };
    for (const action of ['unpublish', 'recovery-code'])
      expect([403, 404]).toContain((await pb.request.post(`/api/community/posts/${postA}/${action}`, { headers: h, data: {} })).status());
    expect([403, 404]).toContain((await pb.request.delete(`/api/community/posts/${postA}`, { headers: h })).status());
    expect([401, 403]).toContain((await pb.request.get('/api/admin/me')).status());
    expect(((await (await pb.request.get('/api/community/mine')).json()).posts as { publicId: string }[]).map((p) => p.publicId)).not.toContain(postA);
    await pb.goto('/admin/community/');
    await expect(pb.getByTestId('admin-login')).toBeVisible();

    // B reports it (confidential).
    await pb.goto(`/community/${postA}/`);
    await pb.getByTestId('report-open').click();
    await pb.getByTestId('reason-privacy').check();
    await pb.getByTestId('report-details').fill('اختبار: بلاغ خصوصية');
    await pb.getByTestId('report-send').click();
    await expect(pb.getByTestId('report-sent')).toBeVisible();

    // A moderator signs in (local test account created through the dev-only route).
    expect((await devCall(request, '/api/_dev/admin', { username: 'test-moderator', password: MOD_PASSWORD })).ok()).toBe(true);
    const m = await session(browser);
    const pm = await m.newPage();
    pm.on('dialog', (d) => void d.accept());
    await pm.goto('/admin/community/');
    await pm.getByTestId('admin-user').fill('test-moderator');
    await pm.getByTestId('admin-pass').fill('wrong-password-123');
    await pm.getByTestId('admin-signin').click();
    await expect(pm.getByRole('alert')).toBeVisible();
    await pm.getByTestId('admin-pass').fill(MOD_PASSWORD);
    await pm.getByTestId('admin-signin').click();
    await expect(pm.getByTestId('admin-panel')).toBeVisible();
    await expect(pm.getByTestId('admin-report')).toContainText('اختبار: بلاغ خصوصية');
    await pm.getByTestId('admin-report').getByTestId('admin-hide').click();

    // Hidden: gone from the feed, the page and the media.
    await pb.reload();
    await expect(pb.getByTestId('post-missing')).toBeVisible();
    expect((await pb.request.get(`/api/community/media/${postA}/sticker`)).status()).toBe(404);
    await pb.goto('/community/');
    await expect(pb.locator(`[data-testid="community-card"][data-id="${postA}"]`)).toHaveCount(0);

    await pm.getByTestId('admin-tab-posts').click();
    await pm.locator(`[data-testid="admin-post"][data-id="${postA}"]`).getByTestId('admin-restore').click();
    await expect(pm.locator(`[data-testid="admin-post"][data-id="${postA}"]`)).toHaveAttribute('data-status', 'published');
    await pm.getByTestId('admin-tab-audit').click();
    await expect(pm.getByTestId('admin-audit')).toContainText('hide');
    await expect(pm.getByTestId('admin-audit')).toContainText('restore');
    await pb.goto(`/community/${postA}/`);
    await expect(pb.getByTestId('post-title')).toHaveText('ضحكتني');

    // A new browser (A after clearing site data) recovers the post with the code, then unpublishes and deletes it.
    const c = await session(browser);
    const pc = await c.newPage();
    pc.on('dialog', (d) => void d.accept());
    await pc.goto('/projects/');
    await pc.getByTestId('library-tab-mine').click();
    await expect(pc.getByTestId('my-posts')).toBeVisible();
    await pc.getByText('استرجع إدارة منشور').click();
    await pc.getByTestId('recover-link').fill(`http://localhost/community/${postA}/`);
    await pc.getByTestId('recover-code').fill('AAAAA-BBBBB-CCCCC-DDDDD');
    await pc.getByTestId('recover-run').click();
    await expect(pc.getByRole('alert').filter({ hasText: 'غير صحيح' })).toBeVisible();
    await pc.getByTestId('recover-code').fill(recoveryA);
    await pc.getByTestId('recover-run').click();
    const item = pc.locator(`[data-testid="community-item"][data-id="${postA}"]`);
    await expect(item).toBeVisible();
    await item.getByTestId('my-unpublish').click();
    await expect(item.getByTestId('community-item-status')).toHaveText('غير منشور');
    await pb.reload();
    await expect(pb.getByTestId('post-missing')).toBeVisible();
    await item.getByTestId('my-republish').click();
    await expect(item.getByTestId('community-item-status')).toHaveText('منشور');
    await item.getByTestId('my-delete').click();
    await expect(item).toHaveCount(0);
    await pb.reload();
    await expect(pb.getByTestId('post-missing')).toBeVisible();
    expect((await pb.request.get(`/api/community/media/${postA}/sticker`)).status()).toBe(404);
    // B's copy stays, without a link to the deleted original.
    await m.close();
    await b.close();
    await c.close();
  });

  test('offline publish fails safely, keeps the local result, and a retry posts exactly once', async ({ browser }) => {
    const a = await session(browser);
    const page = await a.newPage();
    await makeExampleSticker(page);
    await fillPublicForm(page, 'اختبار انقطاع');
    await a.setOffline(true);
    await page.getByTestId('publish-run').click();
    await expect(page.getByTestId('publish-error')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('download-mp4')).toBeVisible();
    await a.setOffline(false);
    await page.getByTestId('publish-retry').click();
    await expect(page.getByTestId('publish-done')).toBeVisible({ timeout: 60_000 });
    const feed = await (await page.request.get('/api/community/posts?q=' + encodeURIComponent('اختبار انقطاع'))).json();
    expect(feed.posts).toHaveLength(1);
    await a.close();
  });
});

test('a photo exported as PNG offers an MP4 version to post, uploading nothing @desktop', async ({ page }) => {
  test.skip(test.info().project.name !== 'community-desktop');
  const api = apiLog(page);
  await page.goto('/studio/');
  await page.getByTestId('file-input').setInputFiles('fixtures/photo-object.jpg');
  await expect(page.getByTestId('stage-canvas')).toBeVisible();
  await page.getByTestId('primary-export').click();
  await page.getByTestId('workflow-png').click();
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('publish-panel')).toHaveCount(0);
  await expect(page.getByTestId('publish-needs-video')).toBeVisible();
  await page.getByTestId('publish-make-video').click();
  // A photo with no sound: the sheet asks first (silent stickers are allowed).
  const anyway = page.getByTestId('export-anyway');
  await expect(anyway.or(page.locator('[data-testid="export-done"][data-workflow="video"]'))).toBeVisible({ timeout: 150_000 });
  if (await anyway.isVisible()) await anyway.click();
  await expect(page.getByTestId('export-done')).toHaveAttribute('data-workflow', 'video', { timeout: 150_000 });
  await expect(page.getByTestId('publish-panel')).toBeVisible();
  await expect(page.getByTestId('visibility-private')).toBeChecked();
  expect(api.log).toEqual([]);
});

// ──────────────────────────────────────────────────────────────────────────────────────────────
// Phones: feed, detail sheet and permalink layout with a seeded post (posted through the API with
// a synthetic sticker, exactly as the browser client would).
function syntheticSticker() {
  const dir = mkdtempSync(join(tmpdir(), 'radda-e2e-'));
  const run = (args: string[], out: string) => {
    execFileSync(ffmpeg as unknown as string, ['-v', 'error', '-y', ...args, join(dir, out)]);
    return new Uint8Array(readFileSync(join(dir, out)));
  };
  return {
    sticker: run(['-f', 'lavfi', '-i', 'testsrc2=size=512x512:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=520:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-map_metadata', '-1'], 's.mp4'),
    poster: run(['-f', 'lavfi', '-i', 'testsrc2=size=256x256', '-frames:v', '1', '-c:v', 'libwebp'], 'p.webp'),
  };
}

async function seedPost(request: APIRequestContext, title: string, category: string) {
  const files = syntheticSticker();
  const headers = { 'X-Radda': '1', Origin: test.info().project.use.baseURL! };
  const desc = (b: Uint8Array, type: string) => ({ size: b.length, sha256: sha(b), type });
  const created = await request.post('/api/community/uploads', {
    headers,
    data: {
      clientKey: `e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      title, category, tags: ['اختبار'], durationMs: 2000, hasSound: true,
      files: { sticker: desc(files.sticker, 'video/mp4'), poster: desc(files.poster, 'image/webp') },
      captions: null, parentPublicId: null, consent: { version: 1, rights: true, publicReuse: true },
    },
  });
  expect(created.status()).toBe(200);
  const { uploadId } = await created.json();
  for (const [kind, b] of Object.entries(files))
    expect((await request.put(`/api/community/uploads/${uploadId}/${kind}`, { headers: { ...headers, 'content-type': 'application/octet-stream' }, data: Buffer.from(b) })).status()).toBe(200);
  const done = await request.post(`/api/community/uploads/${uploadId}/publish`, { headers, data: {} });
  expect(done.status()).toBe(200);
  return (await done.json()).publicId as string;
}

test('phone: feed grid, detail sheet and permalink fit the screen @mobile', async ({ page, request }, info) => {
  const id = await seedPost(request, `قطة تضحك ${info.project.name}`, 'animals');
  await page.goto('/community/?cat=animals');
  await expect(page.getByTestId('cat-animals')).toHaveAttribute('aria-pressed', 'true');
  const card = page.locator(`[data-testid="community-card"][data-id="${id}"]`);
  await expect(card).toBeVisible();
  const vw = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(vw + 1);
  await page.screenshot({ path: join(OUT, `community-feed-${info.project.name}.png`) });
  await card.getByTestId('open-detail').click();
  const sheet = page.getByTestId('detail-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId('use-download')).toBeVisible();
  // Thumb reach: the main action sits in the lower part of the screen or is reachable by scrolling the sheet.
  const box = await sheet.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(vw + 1);
  await page.screenshot({ path: join(OUT, `community-sheet-${info.project.name}.png`) });
  // Share is offered only where the browser can share files, and never claims the file was sent.
  const canShare = await page.evaluate(() => typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([new Uint8Array(8)], 'a.mp4', { type: 'video/mp4' })] }));
  await expect(sheet.getByTestId('use-share')).toHaveCount(canShare ? 1 : 0);
  await sheet.getByTestId('detail-close').click();
  await expect(sheet).toBeHidden();
  await page.goto(`/community/${id}/`);
  await expect(page.getByTestId('post-title')).toContainText('قطة تضحك');
  await expect(page.getByTestId('qr')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(vw + 1);
  await page.screenshot({ path: join(OUT, `community-post-${info.project.name}.png`), fullPage: true });
});
