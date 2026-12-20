import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openApp, openExport, fx } from './helpers';

// Export timing: cold (fresh browser context: encoder not loaded, nothing cached) and warm
// (same page, second export). Results go to docs/perf/<label>.json for PROGRESS.md.
// Only meaningful on one engine at a time; run with: npx playwright test perf --project=chromium-desktop

const LABEL = process.env.PERF_LABEL ?? 'current';
const results: Record<string, number | string> = {};

async function timedExport(page: Page): Promise<number> {
  const t0 = Date.now();
  await page.getByTestId('export-run').click();
  const anyway = page.getByTestId('export-anyway');
  const done = page.getByTestId('export-done');
  await expect(anyway.or(done).or(page.getByTestId('export-progress'))).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(done.or(page.getByTestId('export-error'))).toBeVisible({ timeout: 170_000 });
  await expect(done).toBeVisible();
  return Date.now() - t0;
}

async function again(page: Page, newEnd?: string) {
  // Back to the workflow choice for a second export in the same session.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-sheet')).toHaveCount(0);
  // A small edit forces a real re-encode (otherwise the unchanged result is reused).
  if (newEnd) await page.getByTestId('field-end').fill(newEnd);
  await openExport(page);
}

test.describe.configure({ mode: 'serial' });

test('example (3 s): cold and warm export', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('try-example').click();
  await openExport(page);
  results.exampleCold = await timedExport(page);
  await again(page);
  results.exampleReuse = await timedExport(page);
  await again(page, '2.9');
  results.exampleWarm = await timedExport(page);
  results.exampleEngine = (await page.getByTestId('export-info').getAttribute('data-engine')) ?? '?';
  results.exampleTimings = (await page.getByTestId('export-info').getAttribute('data-timings')) ?? '?';
});

test('720p 10 s video, 5 s selection: cold and warm export', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('file-input').setInputFiles(fx('audio/perf-720p-10s.mp4'));
  await expect(page.getByTestId('stage-canvas')).toBeVisible();
  await page.getByTestId('tab-audio').click();
  await expect(page.getByTestId('audio-ok')).toBeVisible({ timeout: 60_000 });
  await openExport(page);
  results.videoCold = await timedExport(page);
  await again(page, '4.9');
  results.videoWarm = await timedExport(page);
  results.videoEngine = (await page.getByTestId('export-info').getAttribute('data-engine')) ?? '?';
  results.videoFrames = (await page.getByTestId('export-info').getAttribute('data-frames')) ?? '?';
  results.videoTimings = (await page.getByTestId('export-info').getAttribute('data-timings')) ?? '?';
});

test('photo workflow (needs the local encoder): cold, cached core, preloaded', async ({ page }) => {
  const stillExport = async () => {
    await page.getByTestId('file-input').setInputFiles(fx('sticker.png'));
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    await openExport(page);
    await page.getByTestId('workflow-still').click();
  };
  // 1. Nothing cached, no preload: download + compile the core during the export.
  await page.goto('/studio/?preload=0');
  await stillExport();
  results.stillColdNoCache = await timedExport(page);
  // 2. Reload (worker gone) but the core is in Cache Storage: no download, compile only.
  await page.goto('/studio/?preload=0');
  await stillExport();
  results.stillCachedCore = await timedExport(page);
  // 3. Default behaviour: the encoder is warmed up in the background as soon as a photo is opened.
  await page.goto('/studio/');
  await stillExport();
  await expect(page.getByTestId('encoder-ready')).toBeVisible({ timeout: 60_000 });
  results.stillPreloaded = await timedExport(page);
  // 4. Second export on the same page (instance reused), after a change.
  await page.keyboard.press('Escape');
  await page.getByTestId('field-end').fill('2');
  await openExport(page);
  await page.getByTestId('workflow-still').click();
  results.stillWarm = await timedExport(page);
});

test.afterAll(async ({ browserName }) => {
  mkdirSync('docs/perf', { recursive: true });
  const out = { label: LABEL, browser: browserName, date: new Date().toISOString(), ms: results };
  writeFileSync(`docs/perf/${LABEL}-${browserName}.json`, JSON.stringify(out, null, 2));
  console.log('PERF', JSON.stringify(out));
});
