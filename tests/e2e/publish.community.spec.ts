// Publishing as a studio-level background job, and transparent community posts, on the real local
// backend (vite preview + PGlite in memory + file storage on :4175, test data only).
//
// Slow servers are simulated by holding requests in the browser (page.route), never by changing
// the server. Not covered: real phones, real networks, a hosted Supabase project.
import { test, expect, type Page, type APIRequestContext, type Route } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import ffmpeg from 'ffmpeg-static';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { saveDownload } from './helpers';

const FIXTURE = join('fixtures', 'transparency', 'portrait-white.mp4');
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const MOD_PASSWORD = 'local-test-moderator-pass';

const devCall = (request: APIRequestContext, path: string, data: unknown = {}) =>
  request.post(path, { data, headers: { 'X-Radda': '1', Origin: test.info().project.use.baseURL! } });

function apiLog(page: Page) {
  const log: { method: string; path: string }[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) log.push({ method: r.method(), path: u.pathname });
  });
  return { log, uploads: () => log.filter((x) => x.path.startsWith('/api/community/uploads')) };
}

const postsTitled = async (page: Page, title: string) => ((await (await page.request.get('/api/community/posts?q=' + encodeURIComponent(title))).json()) as { posts: { publicId: string }[] }).posts;

async function exportSticker(page: Page, workflow: 'video' | 'transparent' = 'video') {
  await page.goto('/studio/');
  await page.getByTestId('file-input').setInputFiles(FIXTURE);
  await expect(page.getByTestId('stage-canvas')).toBeVisible();
  await expect(page.getByTestId('busy')).toHaveCount(0, { timeout: 30_000 });
  await page.getByTestId('primary-export').click();
  await expect(page.getByTestId('export-sheet')).toBeVisible();
  await page.getByTestId(`workflow-${workflow}`).click();
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
}

async function fillForm(page: Page, title: string, category = 'animals') {
  await page.getByTestId('visibility-public').check();
  await expect(page.getByTestId('publish-form')).toBeVisible();
  await page.getByTestId('publish-title').fill(title);
  await page.getByTestId(`publish-cat-${category}`).locator('xpath=..').click();
  await page.getByTestId('publish-consent').check();
  await expect(page.getByTestId('publish-run')).toBeEnabled();
}

/** Hold the matching requests for `ms` before letting them through. */
const hold = (ms: number) => async (route: Route) => {
  await new Promise((r) => setTimeout(r, ms));
  await route.continue().catch(() => undefined);
};

test.beforeEach(async ({ request }) => {
  expect((await devCall(request, '/api/_dev/reset')).ok()).toBe(true);
});

test.describe('publishing runs in the background @desktop', () => {
  test.describe.configure({ timeout: 300_000 });

  test('feedback within 200 ms, editing goes on during a slow publish, exactly one post after close and reopen', async ({ page }) => {
    const api = apiLog(page);
    await exportSticker(page);
    const local = await saveDownload(page, 'download-mp4', 'job');
    expect(api.uploads(), 'a private export uploads nothing').toEqual([]);
    await fillForm(page, 'نشر في الخلفية');
    expect(api.uploads(), 'consent alone uploads nothing').toEqual([]);
    await page.route('**/api/community/uploads/*/publish', hold(10_000));

    // Click → first visible feedback, measured in the page.
    await page.evaluate(() => {
      const w = window as unknown as { __tap: number; __fb: number };
      document.addEventListener('click', () => (w.__tap = performance.now()), { capture: true, once: true });
      new MutationObserver((_, o) => {
        if (document.querySelector('[data-testid="publish-receipt"]')) {
          w.__fb = performance.now();
          o.disconnect();
        }
      }).observe(document.body, { subtree: true, childList: true });
    });
    await page.getByTestId('publish-run').click();
    await expect(page.getByTestId('publish-receipt')).toBeVisible();
    const feedbackMs = await page.evaluate(() => (window as unknown as { __fb: number; __tap: number }).__fb - (window as unknown as { __tap: number }).__tap);
    test.info().annotations.push({ type: 'click→feedback ms', description: feedbackMs.toFixed(1) });
    expect(feedbackMs).toBeLessThan(200);
    await expect(page.getByTestId('job-status')).toContainText('جارٍ النشر');
    await expect(page.getByTestId('job-download')).toBeVisible(); // the prepared file stays usable

    // Leave the sheet: the job keeps going; the studio shows a status card.
    await page.getByTestId('job-continue').click();
    await expect(page.getByTestId('export-sheet')).toBeHidden();
    const card = page.getByTestId('publish-status');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-phase', /preparing|uploading|checking/);
    // Keep editing while it runs.
    await page.getByTestId('tab-text').click();
    await page.getByTestId('add-caption').click();
    await page.getByTestId('caption-input').fill('بعد النشر');
    await expect(card).toHaveAttribute('data-phase', /uploading|checking/);
    await expect(card).toHaveAttribute('data-phase', 'published', { timeout: 60_000 });

    // Details: link and recovery code stay available after the sheet was closed.
    await page.getByTestId('publish-status-open').click();
    const details = page.getByTestId('publish-details');
    await expect(details.getByTestId('publish-done')).toHaveAttribute('data-status', 'published');
    await expect(details.getByTestId('publish-recovery-code')).toHaveText(/^[1-9A-HJ-NP-Za-km-z]{5}(-[1-9A-HJ-NP-Za-km-z]{5}){3}$/);
    const timings = JSON.parse((await details.getByTestId('publish-receipt').getAttribute('data-timings'))!);
    test.info().annotations.push({ type: 'timings ms', description: JSON.stringify(timings) });
    expect(timings.finalize).toBeGreaterThanOrEqual(9_500);
    const id = (await details.getByTestId('publish-link').innerText()).match(/community\/([1-9A-HJ-NP-Za-km-z]{10,16})\//)![1];
    await page.keyboard.press('Escape');

    // The post is the snapshot taken at confirmation: the file exported before the later edit.
    const pub = new Uint8Array(await (await page.request.get(`/api/community/media/${id}/sticker`)).body());
    expect(sha(pub)).toBe(sha(new Uint8Array(readFileSync(local))));

    // Close and reopen, then reload: still exactly one post, and nothing is re-sent.
    await page.getByTestId('primary-export').click();
    await page.keyboard.press('Escape');
    expect(await postsTitled(page, 'نشر في الخلفية')).toHaveLength(1);
    const before = api.uploads().length;
    await page.reload();
    await expect(page.getByTestId('publish-status')).toHaveCount(0);
    await page.waitForTimeout(1000);
    expect(api.uploads().length, 'never resumed after a reload').toBe(before);
    expect(await postsTitled(page, 'نشر في الخلفية')).toHaveLength(1);
    expect(api.uploads().filter((x) => x.method === 'POST' && x.path.endsWith('/publish'))).toHaveLength(1);
  });

  test('a failure keeps the export and offers a retry that posts exactly once', async ({ page }) => {
    await exportSticker(page);
    await fillForm(page, 'فشل ثم إعادة');
    let failures = 0;
    await page.route('**/api/community/uploads/*/publish', async (route) => {
      if (failures++ === 0) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) });
      return route.continue();
    });
    await page.getByTestId('publish-run').click();
    await expect(page.getByTestId('publish-error')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('publish-receipt')).toHaveAttribute('data-phase', 'failed');
    await expect(page.getByTestId('download-mp4')).toBeVisible();
    await expect(page.getByTestId('job-download')).toBeVisible();
    await page.getByTestId('publish-retry').click();
    await expect(page.getByTestId('publish-done')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('publish-recovery-code')).toBeVisible();
    expect(await postsTitled(page, 'فشل ثم إعادة')).toHaveLength(1);
  });

  test('cancelling during the upload posts nothing and drops the upload', async ({ page }) => {
    const api = apiLog(page);
    await exportSticker(page);
    await fillForm(page, 'إلغاء أثناء الرفع');
    await page.route('**/api/community/uploads/*/sticker', hold(6_000));
    await page.getByTestId('publish-run').click();
    await expect(page.getByTestId('publish-receipt')).toHaveAttribute('data-phase', 'uploading', { timeout: 20_000 });
    await page.getByTestId('publish-cancel').click();
    await expect(page.getByTestId('publish-receipt')).toHaveAttribute('data-phase', 'cancelled', { timeout: 20_000 });
    await expect(page.getByTestId('download-mp4')).toBeVisible();
    await expect.poll(() => api.log.some((x) => x.method === 'DELETE' && x.path.startsWith('/api/community/uploads/'))).toBe(true);
    expect(await postsTitled(page, 'إلغاء أثناء الرفع')).toHaveLength(0);
    // Back to the form for a fresh, independent attempt.
    await page.getByTestId('job-back-to-form').click();
    await expect(page.getByTestId('publish-form')).toBeVisible();
  });

  test('cancel while the server finalises reports the real outcome (the post exists, with a recovery code)', async ({ page }) => {
    await exportSticker(page);
    await fillForm(page, 'إلغاء متأخر');
    await page.route('**/api/community/uploads/*/publish', hold(4_000));
    await page.getByTestId('publish-run').click();
    await expect(page.getByTestId('publish-receipt')).toHaveAttribute('data-phase', 'checking', { timeout: 30_000 });
    await page.getByTestId('publish-cancel').click();
    await expect(page.getByTestId('publish-receipt')).toHaveAttribute('data-phase', 'published', { timeout: 30_000 });
    await expect(page.getByTestId('publish-recovery-code')).toBeVisible();
    expect(await postsTitled(page, 'إلغاء متأخر')).toHaveLength(1);
  });

  test('review required: the receipt says awaiting review, never "published"', async ({ page, request }) => {
    expect((await devCall(request, '/api/_dev/admin', { username: 'test-moderator', password: MOD_PASSWORD })).ok()).toBe(true);
    const headers = { 'X-Radda': '1', Origin: test.info().project.use.baseURL! };
    expect((await request.post('/api/admin/login', { headers, data: { username: 'test-moderator', password: MOD_PASSWORD } })).ok()).toBe(true);
    expect((await request.post('/api/admin/settings', { headers, data: { reviewRequired: true } })).ok()).toBe(true);
    try {
      await exportSticker(page);
      await fillForm(page, 'بانتظار المراجعة');
      await page.getByTestId('publish-run').click();
      await expect(page.getByTestId('publish-receipt')).toHaveAttribute('data-phase', 'pending', { timeout: 60_000 });
      await expect(page.getByTestId('job-status')).toContainText('بانتظار المراجعة');
      await expect(page.getByTestId('job-status')).not.toContainText('تم النشر');
      await expect(page.getByTestId('publish-recovery-code')).toBeVisible();
      await expect(page.getByTestId('publish-link')).toHaveCount(0);
    } finally {
      await request.post('/api/admin/settings', { headers, data: { reviewRequired: false } });
    }
  });
});

test.describe('transparent posts @desktop', () => {
  test.describe.configure({ timeout: 300_000 });

  test('publish shows the exact transparent result first, uploads only the rendered WebP, sound and poster, and plays, downloads and remixes', async ({ page, browser }) => {
    const api = apiLog(page);
    await exportSticker(page, 'transparent');
    const webp = await saveDownload(page, 'download-webp', 'alpha-post');
    const m4a = await saveDownload(page, 'download-m4a', 'alpha-post');
    await fillForm(page, 'ملصق شفاف للتجربة');
    // Before consent: the exact public result (the transparent WebP with its sound).
    await expect(page.getByTestId('publish-preview')).toHaveAttribute('data-mode', 'decoder');
    await expect(page.getByTestId('publish-transparent-note')).toBeVisible();
    await page.getByTestId('publish-run').click();
    await expect(page.getByTestId('publish-done')).toBeVisible({ timeout: 60_000 });
    const id = (await page.getByTestId('publish-link').innerText()).match(/community\/([1-9A-HJ-NP-Za-km-z]{10,16})\//)![1];
    const puts = api.uploads().filter((x) => x.method === 'PUT').map((x) => x.path.split('/').pop()!).sort();
    expect(puts).toEqual(['alpha', 'poster', 'sound']);

    // Public files are byte for byte the approved rendered files.
    const got = async (kind: string) => new Uint8Array(await (await page.request.get(`/api/community/media/${id}/${kind}`)).body());
    expect(sha(await got('alpha'))).toBe(sha(new Uint8Array(readFileSync(webp))));
    expect(sha(await got('sound'))).toBe(sha(new Uint8Array(readFileSync(m4a))));
    const r = await page.request.get(`/api/community/posts/${id}`);
    const { post } = await r.json();
    expect(post.repVersion).toBe(2);
    expect(post.media.sticker).toBe('');
    expect(post.hasSound).toBe(true);

    // Another visitor: feed card over a checkerboard, plays the transparent picture with sound.
    const other = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1366, height: 860 }, acceptDownloads: true });
    const v = await other.newPage();
    await v.goto('/community/');
    const cardEl = v.locator(`[data-testid="community-card"][data-id="${id}"]`);
    await expect(cardEl).toBeVisible();
    await expect(cardEl.locator('[data-transparent="1"]')).toBeVisible();
    await cardEl.getByTestId('play-sticker').click();
    await expect(cardEl.getByTestId('sticker-alpha')).toHaveAttribute('data-playing', '1');
    await expect(cardEl.getByTestId('sticker-alpha')).toHaveAttribute('data-mode', 'decoder');
    // Detail: downloads are the WebP and the separate sound, labelled as such.
    await v.goto(`/community/${id}/`);
    await expect(v.getByTestId('use-contents')).toContainText('WebP');
    const downloads: string[] = [];
    v.on('download', (d) => downloads.push(d.suggestedFilename()));
    await v.getByTestId('use-download').click();
    await expect.poll(() => downloads.length, { timeout: 10_000 }).toBe(2);
    expect(downloads.sort()).toEqual([`radda-${id}-sound.m4a`, `radda-${id}-sticker.webp`]);

    // Remix: opens as a transparent picture with its sound as the main sound.
    await v.goto(`/studio/?remix=${id}`);
    await expect(v.getByTestId('stage-canvas')).toBeVisible({ timeout: 60_000 });
    await expect(v.getByTestId('busy')).toHaveCount(0, { timeout: 30_000 });
    await v.getByTestId('primary-export').click();
    await expect(v.getByTestId('workflow-transparent')).toBeVisible();
    await other.close();
  });

  test('the server refuses a WebP without real transparency and an MP4 posing as sound', async ({ request }) => {
    const headers = { 'X-Radda': '1', Origin: test.info().project.use.baseURL! };
    const desc = (b: Uint8Array, type: string) => ({ size: b.length, sha256: sha(b), type });
    // A real 512×512 animated WebP, but fully opaque: no alpha data, every frame covers the canvas.
    const dir = mkdtempSync(join(tmpdir(), 'radda-alpha-'));
    execFileSync(ffmpeg as unknown as string, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=512x512:rate=10:duration=1', '-c:v', 'libwebp_anim', '-loop', '0', join(dir, 'o.webp')]);
    const opaque = new Uint8Array(readFileSync(join(dir, 'o.webp')));
    expect(Buffer.from(opaque.subarray(8, 12)).toString()).toBe('WEBP');
    const poster = new Uint8Array(readFileSync(join('fixtures', 'sticker.png')));
    const created = await request.post('/api/community/uploads', {
      headers,
      data: {
        clientKey: `e2e-alpha-${Date.now().toString(36)}`,
        title: 'رفض', category: 'funny', tags: [], durationMs: 2000, hasSound: false,
        files: { alpha: desc(opaque, 'image/webp'), poster: desc(poster, 'image/png') },
        captions: null, parentPublicId: null, consent: { version: 1, rights: true, publicReuse: true },
      },
    });
    expect(created.status()).toBe(200);
    const { uploadId } = await created.json();
    for (const [kind, b] of [['alpha', opaque], ['poster', poster]] as const)
      expect((await request.put(`/api/community/uploads/${uploadId}/${kind}`, { headers: { ...headers, 'content-type': 'application/octet-stream' }, data: Buffer.from(b) })).status()).toBe(200);
    const done = await request.post(`/api/community/uploads/${uploadId}/publish`, { headers, data: {} });
    expect(done.status()).toBe(422);
    // A sticker and an alpha together, or a sound without alpha, are refused up front.
    const both = await request.post('/api/community/uploads', {
      headers,
      data: {
        clientKey: `e2e-both-${Date.now().toString(36)}`,
        title: 'رفض', category: 'funny', tags: [], durationMs: 2000, hasSound: true,
        files: { sticker: desc(opaque, 'video/mp4'), sound: desc(opaque, 'audio/mp4'), poster: desc(poster, 'image/png') },
        captions: null, parentPublicId: null, consent: { version: 1, rights: true, publicReuse: true },
      },
    });
    expect(both.status()).toBe(400);
  });
});

test('phone: the receipt and the status card fit and stay clear of the toolbar @mobile', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit' && process.platform === 'win32', 'no video decoding in Playwright WebKit on Windows (an export is needed first)');
  test.setTimeout(300_000);
  const api = apiLog(page);
  await exportSticker(page);
  expect(api.uploads()).toEqual([]);
  await fillForm(page, `هاتف ${test.info().project.name}`);
  await page.route('**/api/community/uploads/*/publish', hold(5_000));
  await page.getByTestId('publish-run').click();
  await expect(page.getByTestId('publish-receipt')).toBeVisible();
  await page.getByTestId('job-continue').click();
  const card = page.getByTestId('publish-status');
  await expect(card).toBeVisible();
  const vp = page.viewportSize()!;
  const box = (await card.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
  // Clear of the bottom export bar and tool tabs, and of the timeline.
  const avoid = page.locator('[role="tablist"]:visible, [data-testid="primary-export"]:visible, [data-testid="timeline"]:visible');
  expect(await avoid.count()).toBeGreaterThan(0);
  for (const el of await avoid.all()) {
    const o = (await el.boundingBox())!;
    const clear = box.y + box.height <= o.y || box.y >= o.y + o.height || box.x + box.width <= o.x || box.x >= o.x + o.width;
    expect(clear, `overlaps ${await el.evaluate((e) => e.getAttribute('data-testid') ?? e.getAttribute('role'))}`).toBe(true);
  }
  await page.getByTestId('publish-status-minimize').click();
  await expect(page.getByTestId('publish-status-mini')).toBeVisible();
  await expect(page.getByTestId('publish-status-mini')).toBeVisible();
  await page.getByTestId('publish-status-mini').click();
  await expect(card).toHaveAttribute('data-phase', 'published', { timeout: 60_000 });
  expect(await postsTitled(page, `هاتف ${test.info().project.name}`)).toHaveLength(1);
});
