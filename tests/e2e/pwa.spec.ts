import { test, expect, type Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Installable app: manifest + icons, service worker with a safe cache, offline pages, updates.

const cachedUrls = (page: Page) =>
  page.evaluate(async () => {
    const out: string[] = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname);
    return out;
  });

const swReady = (page: Page) => page.evaluate(() => navigator.serviceWorker.ready.then((r) => !!r.active));

test('manifest and icons are complete and both documents link them', async ({ page, request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.status()).toBe(200);
  const m = await res.json();
  expect(m).toMatchObject({ display: 'standalone', start_url: '/studio/', scope: '/', lang: 'ar', dir: 'rtl' });
  expect(m.theme_color).toMatch(/^#[0-9a-f]{6}$/);
  const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  expect(m.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  for (const i of [...m.icons, { src: '/icons/apple-touch-icon.png' }, { src: '/icons/favicon-32.png' }]) expect((await request.get(i.src)).status(), i.src).toBe(200);
  for (const s of m.shortcuts) expect((await request.get(s.url)).status(), s.url).toBe(200);
  for (const path of ['/', '/studio/', '/en/guide/']) {
    await page.goto(path);
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
  }
});

test('the site installs a small cache: no editor engine, no models, no media', async ({ page }) => {
  await page.goto('/');
  expect(await swReady(page)).toBe(true);
  await expect.poll(async () => (await cachedUrls(page)).includes('/en/'), { timeout: 15000 }).toBe(true);
  const urls = await cachedUrls(page);
  expect(urls.filter((u) => /\/(ffmpeg|ort|models)\/|\.onnx|\.wasm|studio-/.test(u))).toEqual([]);
});

test('after one studio visit the studio and the site open offline; heavy files are never cached', async ({ page, context }) => {
  await page.goto('/studio/');
  await page.getByTestId('try-example').waitFor();
  expect(await swReady(page)).toBe(true);
  // The studio asks the worker to keep its own files.
  await expect(page.locator('html')).toHaveAttribute('data-offline-ready', '', { timeout: 20000 });
  expect((await cachedUrls(page)).some((u) => u.startsWith('/assets/studio-'))).toBe(true);
  await page.goto('/');
  await page.getByTestId('hero-cta').waitFor();
  await context.setOffline(true);
  try {
    await page.goto('/studio/?example=1');
    await page.getByTestId('primary-export').or(page.getByTestId('incoming-confirm')).first().waitFor({ timeout: 20000 });
    await page.goto('/projects/');
    await expect(page.getByTestId('try-example').or(page.getByRole('dialog')).first()).toBeVisible();
    await page.goto('/');
    await expect(page.getByTestId('page-home')).toBeVisible();
    // A page never opened falls back to the cached home of its language instead of an error.
    await page.goto('/en/terms/');
    await expect(page.locator('#root')).not.toBeEmpty();
  } finally {
    await context.setOffline(false);
  }
  const urls = await cachedUrls(page);
  expect(urls.filter((u) => /\/(ffmpeg|ort|models)\/|\.onnx|\.wasm$/.test(u))).toEqual([]);
});

test('a new version waits for the user, then "Update" switches to it', async ({ page }) => {
  await page.goto('/en/');
  expect(await swReady(page)).toBe(true);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // Deploy a changed worker (the preview server serves dist/ as it is on disk), then let the
  // browser check for it the way it does on its own.
  const file = resolve('dist/sw.js');
  const original = readFileSync(file, 'utf8');
  // A release changes the worker's version string (and the files it lists).
  const next = original.replace(/const VERSION = "([0-9a-f]+)";/, (_m, v: string) => `const VERSION = "${v}-next";`);
  expect(next).not.toBe(original);
  writeFileSync(file, next);
  try {
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
    await expect(page.getByTestId('update-ready')).toBeVisible({ timeout: 15000 });
  } finally {
    writeFileSync(file, original);
  }
  const toast = page.getByTestId('update-ready');
  await expect(toast).toBeVisible({ timeout: 15000 });
  await expect(toast).toContainText('new version');
  const nav = page.waitForEvent('framenavigated');
  await page.getByTestId('apply-update').click();
  await nav;
  await expect(page.getByTestId('page-home')).toBeVisible();
  await expect(page.getByTestId('update-ready')).toHaveCount(0);
});

test('the guide explains installing honestly', async ({ page }) => {
  await page.goto('/guide/');
  const s = page.getByTestId('install');
  await expect(s).toContainText('إضافة إلى الشاشة الرئيسية');
  await expect(page.getByTestId('install-note')).toContainText('لا يحصل على أي صلاحيات خاصة في واتساب');
  // The button only exists when the browser really offers installation.
  await expect(page.getByTestId('install-button')).toHaveCount(0);
});
