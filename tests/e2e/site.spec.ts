import { test, expect, type Page } from '@playwright/test';
import { trackRequests } from './helpers';

// Public website: routes, languages, links into the studio, playable templates, 404.

const PAGES = [
  { path: '/', testid: 'page-home' },
  { path: '/templates/', testid: 'page-templates' },
  { path: '/guide/', testid: 'page-guide' },
  { path: '/privacy/', testid: 'page-privacy' },
  { path: '/terms/', testid: 'page-terms' },
  { path: '/about/', testid: 'page-about' },
];

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}

test('every public page renders in Arabic and English with its own head, and nothing loads from elsewhere', async ({ page }) => {
  const errors = watchErrors(page);
  const net = trackRequests(page);
  for (const lang of ['ar', 'en'] as const) {
    for (const p of PAGES) {
      const url = (lang === 'en' ? '/en' : '') + p.path;
      const res = await page.goto(url);
      expect(res?.status(), url).toBe(200);
      // Pre-rendered: the content is in the HTML before any script runs.
      const html = (await res?.text()) ?? '';
      expect(html, url).toContain(`data-testid="${p.testid}"`);
      expect(html).toContain('rel="canonical"');
      await expect(page.getByTestId(p.testid)).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
      await expect(page.locator('h1')).toHaveCount(1);
      expect(await page.title()).toMatch(lang === 'ar' ? /ردّة/ : /Radda/);
      await expect(page.getByTestId('not-affiliated')).toContainText(lang === 'ar' ? 'غير تابع' : 'not affiliated');
    }
  }
  expect(errors).toEqual([]);
  expect(net.external()).toEqual([]);
});

test('the language switch opens the same page in the other language', async ({ page, isMobile }) => {
  await page.goto('/guide/');
  if (isMobile) {
    await page.getByTestId('nav-menu').click();
    await page.getByTestId('mobile-menu').getByRole('link', { name: 'English' }).click();
  } else await page.getByTestId('lang-switch').click();
  await expect(page).toHaveURL(/\/en\/guide\/$/);
  await expect(page.getByTestId('page-guide')).toContainText('How to make a WhatsApp sticker');
  await page.getByTestId('footer-lang').click();
  await expect(page).toHaveURL(/\/guide\/$/);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});

test('navigation links lead to real places', async ({ page, isMobile }) => {
  await page.goto('/about/');
  const nav = isMobile ? page.getByTestId('mobile-menu') : page.getByTestId('site-nav');
  if (isMobile) await page.getByTestId('nav-menu').click();
  await nav.getByRole('link', { name: 'القوالب' }).first().click();
  await expect(page.getByTestId('page-templates')).toBeVisible();
  if (isMobile) await page.getByTestId('nav-menu').click();
  await nav.getByRole('link', { name: 'الرئيسية' }).first().click();
  await expect(page.getByTestId('page-home')).toBeVisible();
  // Every in-page anchor used by the nav exists on the home page.
  for (const id of ['features', 'how', 'faq']) {
    const href = await page.locator(`a[href="#${id}"]`).first().getAttribute('href');
    expect(href).toBe(`#${id}`);
    await expect(page.locator(`#${id}`)).toHaveCount(1);
  }
  // Footer links all resolve.
  const hrefs = await page.getByTestId('site-footer').locator('a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  for (const h of new Set(hrefs)) {
    const r = await page.request.get(h.split('#')[0]);
    expect(r.status(), h).toBe(200);
  }
});

test('theme switch applies and is remembered', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByTestId('theme-switch').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.goto('/privacy/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByTestId('theme-switch').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test.describe('into the studio', () => {
  test.skip(({ isMobile }) => !!isMobile, 'desktop flow (phones are covered by the mobile spec)');

  test('a template card plays its sound and opens in the studio with its sounds and texts', async ({ page }) => {
    await page.goto('/templates/');
    const card = page.locator('[data-testid="sticker-card"][data-id="cat"]');
    await card.scrollIntoViewIfNeeded();
    await card.getByTestId('sticker-play').click();
    await expect(card).toHaveAttribute('data-state', 'playing');
    await expect(card).toHaveAttribute('data-state', 'idle', { timeout: 6000 });
    await card.getByTestId('sticker-customize').click();
    await expect(page).toHaveURL(/\/studio\/$/); // query removed after it is used
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    await expect(page.getByRole('textbox', { name: /اسم المشروع|Project name/ })).toHaveValue(/قطّوس/);
  });

  test('"Try an example" opens the example; an unsaved draft is never replaced without asking', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('hero-example').click();
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    await page.waitForTimeout(2000); // draft written
    await page.goto('/studio/?template=gaming');
    await expect(page.getByTestId('incoming-confirm')).toBeVisible();
    await expect(page.getByTestId('draft-banner')).toBeVisible();
    await page.getByTestId('incoming-open').click();
    await expect(page.getByRole('textbox', { name: /اسم المشروع|Project name/ })).toHaveValue(/ألعاب/);
  });

  test('/projects/ opens the studio with the library; the studio logo leads home', async ({ page }) => {
    await page.goto('/projects/');
    await expect(page.getByRole('dialog', { name: /مشاريعي|My projects/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('studio-home').click();
    await expect(page.getByTestId('page-home')).toBeVisible();
  });

  test('the primary call to action opens the real editor', async ({ page }) => {
    await page.goto('/en/');
    await page.getByTestId('hero-cta').click();
    await expect(page).toHaveURL(/\/studio\/$/);
    await expect(page.getByTestId('file-input')).toBeAttached();
    await expect(page.getByTestId('try-example')).toHaveText(/Try an example/); // the studio follows the site language
  });
});

test('unknown addresses show the 404 page (noindex)', async ({ page }) => {
  const res = await page.request.get('/404.html');
  expect(await res.text()).toContain('<meta name="robots" content="noindex" />');
  await page.goto('/no-such-page/');
  await expect(page.getByTestId('page-404')).toBeVisible();
  await page.goto('/en/no-such-page/');
  await expect(page.getByTestId('page-404')).toContainText('This page does not exist');
});

test.describe('home page', () => {
  test('the home page never downloads the editing engine', async ({ page }) => {
    const net = trackRequests(page);
    await page.goto('/');
    await page.getByTestId('hero-cta').waitFor();
    // Scroll the whole page so every lazy part (gallery included) has a chance to load.
    const h = await page.evaluate(() => document.body.scrollHeight);
    for (let y = 0; y < h; y += 600) await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(800);
    const heavy = net.urls.filter((u) => /ffmpeg|\/ort\/|\/models\/|onnx|mediabunny|\.wasm/i.test(u));
    expect(heavy).toEqual([]);
  });

  test('hero: the phrases rotate as whole phrases, stickers play on tap, and nothing sounds by itself', async ({ page }) => {
    await page.goto('/');
    const rot = page.getByTestId('hero-rotator');
    // Screen readers get all phrases once; the animated copy is hidden from them.
    await expect(rot).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('h1 .sr-only')).toContainText('ملصقات بصوتك');
    const visible = () => rot.locator('span.opacity-100').innerText();
    const first = await visible();
    await expect.poll(visible, { timeout: 6000 }).not.toBe(first);
    // No sticker plays until it is tapped.
    await expect(page.locator('.sticker-btn[data-playing]')).toHaveCount(0);
    const s = page.getByTestId('chat-sticker');
    await s.click();
    await expect(s).toHaveAttribute('data-playing', 'true');
    await expect(s).not.toHaveAttribute('data-playing', /.*/, { timeout: 5000 });
  });

  test('showcase: real studio screenshots, step tabs and a pause control', async ({ page }) => {
    await page.goto('/en/');
    const img = page.getByTestId('showcase-image');
    await img.scrollIntoViewIfNeeded();
    await page.getByTestId('showcase-text').click();
    await expect(page.getByTestId('showcase-text')).toHaveAttribute('aria-selected', 'true');
    await expect(img).toHaveAttribute('src', '/showcase/en-text.webp');
    // Choosing a step stops the autoplay; the toggle starts it again.
    await expect(page.getByTestId('showcase-toggle')).toContainText('Play');
    for (const step of ['video', 'audio', 'text', 'background', 'preview', 'export']) {
      for (const file of [`/showcase/en-${step}.webp`, `/showcase/en-${step}-640.webp`]) {
        const res = await page.request.get(file);
        expect(res.status(), file).toBe(200);
        expect(res.headers()['content-type']).toContain('image/webp');
      }
    }
    // The browser picked a real screenshot for its screen size (640 px copy on phones, full size otherwise).
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => (el.complete && el.naturalWidth > 0 ? el.currentSrc : '')))
      .toMatch(/\/showcase\/en-text(-640)?\.webp$/);
    const wide = page.viewportSize()!.width >= 1024;
    if (wide) expect(await img.evaluate((el: HTMLImageElement) => el.currentSrc)).toMatch(/en-text\.webp$/);
  });

  test('features, steps and FAQ: real content, accordion is keyboard friendly', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#features [data-testid^="feature-"]')).toHaveCount(9);
    await expect(page.locator('#how ol > li')).toHaveCount(4);
    const qs = page.getByTestId('faq-q');
    await expect(qs).toHaveCount(9);
    await expect(qs.first()).toHaveAttribute('aria-expanded', 'true');
    await qs.nth(2).focus();
    await page.keyboard.press('Enter');
    await expect(qs.nth(2)).toHaveAttribute('aria-expanded', 'true');
    await expect(qs.first()).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('faq-a').nth(2)).toContainText(/iPhone|آيفون/);
    // No pricing anywhere: the free section lists what is NOT there.
    await expect(page.getByTestId('free')).not.toContainText(/\$|€|ريال|درهم|\/month|شهريًا/);
  });

  test('no sideways scrolling at phone width, and reduced motion keeps everything still and visible', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.getByTestId('hero-cta').waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'none');
    // Nothing waits hidden for a scroll reveal, and the rotating phrase stays on the first one.
    await expect(page.locator('[data-reveal="pending"]')).toHaveCount(0);
    const rot = page.getByTestId('hero-rotator').locator('span.opacity-100');
    const first = await rot.innerText();
    await page.waitForTimeout(3000);
    expect(await rot.innerText()).toBe(first);
    await page.goto('/en/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await ctx.close();
  });
});

test.describe('search and sharing metadata', () => {
  test('social cards, structured data, sitemap and robots', async ({ page, request }) => {
    for (const lang of ['ar', 'en'] as const) {
      await page.goto(lang === 'en' ? '/en/' : '/');
      const meta = (sel: string) => page.locator(sel).getAttribute('content');
      expect(await meta('meta[property="og:image"]')).toMatch(new RegExp(`/og-${lang}\\.png$`));
      expect(await meta('meta[name="twitter:card"]')).toBe('summary_large_image');
      const img = await request.get(`/og-${lang}.png`);
      expect(img.status()).toBe(200);
      expect(img.headers()['content-type']).toContain('image/png');
      // JSON-LD parses and states only facts the page shows (free, no ratings or reviews).
      const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
      const data = blocks.map((b) => JSON.parse(b));
      const types = data.map((d) => d['@type']);
      expect(types).toEqual(expect.arrayContaining(['WebSite', 'WebApplication', 'FAQPage']));
      const app = data.find((d) => d['@type'] === 'WebApplication');
      expect(app.offers.price).toBe('0');
      expect(JSON.stringify(data)).not.toMatch(/aggregateRating|"@type":"Review"|reviewCount/i);
      const faq = data.find((d) => d['@type'] === 'FAQPage');
      expect(faq.mainEntity).toHaveLength(9);
    }
    await page.goto('/en/guide/');
    const crumbs = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent()) ?? '{}');
    expect(crumbs['@type']).toBe('BreadcrumbList');

    const map = await (await request.get('/sitemap.xml')).text();
    expect(map).toContain('<urlset');
    expect(map.match(/<loc>/g)).toHaveLength(14);
    expect(map).toContain('/community/</loc>');
    expect(map).not.toContain('/studio/');
    expect(map).not.toContain('/admin/');
    expect(map).not.toContain('/community/post/');
    expect(map).toContain('hreflang="en"');
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toMatch(/Sitemap: .*\/sitemap\.xml/);
    expect(robots).toContain('Disallow: /studio/');
    expect(robots).toContain('Disallow: /admin/');
    expect(robots).toContain('Disallow: /api/');
  });

  test('production security headers are served (same file as Vercel) and the pages respect them', async ({ page, request }) => {
    const res = await request.get('/');
    const h = res.headers();
    expect(h['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(h['content-security-policy']).not.toContain("'unsafe-inline' 'self' 'wasm");
    expect(h['cross-origin-opener-policy']).toBe('same-origin');
    expect(h['cross-origin-embedder-policy']).toBe('require-corp');
    expect(h['x-content-type-options']).toBe('nosniff');
    // No inline scripts that the policy would block (JSON-LD data blocks are not executed).
    for (const path of ['/', '/studio/']) {
      const html = await (await request.get(path)).text();
      expect(html.match(/<script(?![^>]*\b(src|type="application\/ld\+json")=?)[^>]*>/g) ?? [], path).toEqual([]);
    }
    const violations: string[] = [];
    page.on('console', (m) => /Content Security Policy|Refused to/.test(m.text()) && violations.push(m.text()));
    await page.goto('/');
    await page.getByTestId('chat-sticker').click();
    await page.goto('/studio/?example=1');
    await page.getByTestId('primary-export').or(page.getByTestId('incoming-confirm')).first().waitFor();
    expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
    expect(violations).toEqual([]);
  });
});
