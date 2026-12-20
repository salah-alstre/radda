import { expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const OUT = resolve('fixtures/out');
mkdirSync(OUT, { recursive: true });
export const fx = (n: string) => resolve('fixtures', n);

/** Records every network request so tests can prove media stays local. */
export function trackRequests(page: Page) {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  return {
    urls,
    external: () => urls.filter((u) => !u.startsWith('http://localhost:4173') && !u.startsWith('blob:') && !u.startsWith('data:')),
  };
}

export async function openApp(page: Page) {
  const q = new URLSearchParams(process.env.APP_QUERY ?? '');
  if (process.env.CORE) q.set('core', process.env.CORE);
  await page.goto('/studio/' + (q.toString() ? '?' + q.toString() : ''));
  await expect(page.getByTestId('try-example')).toBeVisible();
}

export async function loadFile(page: Page, name: string) {
  await page.getByTestId('file-input').setInputFiles(fx(name));
  await expect(page.getByTestId('stage-canvas')).toBeVisible();
  await expect(page.getByTestId('busy')).toHaveCount(0, { timeout: 30_000 });
}

export async function openExport(page: Page) {
  await page.getByTestId('primary-export').click();
  await expect(page.getByTestId('export-sheet')).toBeVisible();
}

/** Click a download button and save the file; returns its path. */
export async function saveDownload(page: Page, testId: string, prefix: string): Promise<string> {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId(testId).click()]);
  const name = dl.suggestedFilename();
  const path = join(OUT, `${prefix}-${name}`);
  await dl.saveAs(path);
  return path;
}

export async function runExport(page: Page, timeout = 150_000) {
  await page.getByTestId('export-run').click();
  const anyway = page.getByTestId('export-anyway');
  const done = page.getByTestId('export-done');
  await expect(anyway.or(done).or(page.getByTestId('export-progress'))).toBeVisible();
  await expect(done.or(page.getByTestId('export-error'))).toBeVisible({ timeout });
  await expect(done).toBeVisible();
}
