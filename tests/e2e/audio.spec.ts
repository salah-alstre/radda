import { test, expect, type Page } from '@playwright/test';
import { openApp, openExport, runExport, saveDownload, fx } from './helpers';
import { decodeAudio, onsetTime, tonePower } from './media';

// Regression suite for "the browser could not read this clip's sound" although the clip has audio.
// Fixtures: `npm run fixtures` (scripts/make-audio-fixtures.mjs). Every clip has an 880 Hz tone that
// starts at exactly 1.0 s; the exported MP4 must contain it at the same moment.


/** Load a clip; if this engine cannot play the video, take the app's own local-conversion path. */
async function loadFile(page: Page, name: string) {
  await page.getByTestId('file-input').setInputFiles(fx(name));
  const canvas = page.getByTestId('stage-canvas');
  const convert = page.getByTestId('convert-video');
  await expect(canvas.or(convert)).toBeVisible({ timeout: 30_000 });
  if (await convert.isVisible()) {
    console.log(name, 'not playable in this engine: converting locally');
    await convert.click();
    await expect(canvas).toBeVisible({ timeout: 120_000 });
  }
  await expect(page.getByTestId('busy')).toHaveCount(0, { timeout: 120_000 });
}

// Playwright's WebKit build for Windows has no video playback at all (even H.264), so video-source
// tests cannot run there; real Safari is not affected. Audio-only paths still run on WebKit below.
const noVideoEngine = (browserName: string) => browserName === 'webkit' && process.platform === 'win32';

async function audioOutcome(page: Page) {
  await page.getByTestId('tab-audio').click();
  const ok = page.getByTestId('audio-ok');
  const none = page.getByTestId('audio-none-note');
  const failed = page.getByTestId('audio-failed');
  await expect(ok.or(none).or(failed)).toBeVisible({ timeout: 90_000 });
  const attempts = await page.getByTestId('audio-attempt').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-method')}:${e.getAttribute('data-ok')}`));
  if (await ok.isVisible()) return { status: 'ok', attempts };
  if (await none.isVisible()) return { status: 'none', attempts };
  return { status: (await failed.getAttribute('data-status')) ?? 'failed', attempts };
}

async function exportAndCheck(page: Page, prefix: string, expectedOnset = 1) {
  await openExport(page);
  await runExport(page);
  const file = await saveDownload(page, 'download-mp4', prefix);
  const pcm = decodeAudio(file);
  const onset = onsetTime(pcm);
  const p880 = tonePower(pcm, 880);
  console.log(`${prefix}: onset=${onset?.toFixed(3)} p880=${p880.toExponential(2)}`);
  expect(onset).not.toBeNull();
  expect(Math.abs(onset! - expectedOnset)).toBeLessThan(0.06);
  expect(p880).toBeGreaterThan(1e-3);
  return pcm;
}

const cases: { file: string; method?: string }[] = [
  { file: 'audio/mov-pcm-s16le.mov' },
  { file: 'audio/mov-aac-rotated.mov' },
  { file: 'audio/mp4-mp3.mp4' },
  { file: 'audio/mkv-opus.mkv' },
  { file: 'audio/webm-vp9-opus.webm' },
  // Not decodable by Chromium's own decoder: must fall back to the local FFmpeg decoder.
  { file: 'audio/mp4-ac3.mp4', method: 'ffmpeg' },
  { file: 'audio/3gp-amr.3gp', method: 'ffmpeg' },
];

for (const c of cases) {
  test(`original sound is extracted and exported in sync: ${c.file}`, async ({ page, browserName }) => {
    test.skip(noVideoEngine(browserName), 'no video playback in Playwright WebKit on Windows');
    await openApp(page);
    await loadFile(page, c.file);
    const r = await audioOutcome(page);
    console.log(c.file, JSON.stringify(r));
    expect(r.status).toBe('ok');
    if (c.method) expect(r.attempts).toContain(`${c.method}:true`);
    // Auto-selected, never switched to silence.
    await expect(page.getByTestId('audio-original')).toHaveAttribute('aria-pressed', 'true');
    await exportAndCheck(page, c.file.replace(/\W+/g, '-'));
  });
}

test('two audio tracks: the primary (first) track is used even when only FFmpeg can decode it', async ({ page, browserName }) => {
  test.skip(noVideoEngine(browserName), 'no video playback in Playwright WebKit on Windows');
  await openApp(page);
  await loadFile(page, 'audio/mov-two-tracks.mov');
  const r = await audioOutcome(page);
  console.log('two-tracks', JSON.stringify(r));
  expect(r.status).toBe('ok');
  await openExport(page);
  await runExport(page);
  const pcm = decodeAudio(await saveDownload(page, 'download-mp4', 'two-tracks'));
  // Track 0 (220 Hz, AC-3) is what players play: it must win over the 880 Hz AAC track.
  expect(tonePower(pcm, 220)).toBeGreaterThan(tonePower(pcm, 880) * 10);
});

test('first track undecodable everywhere (iPhone spatial audio): the next track is used', async ({ page, browserName }) => {
  test.skip(noVideoEngine(browserName), 'no video playback in Playwright WebKit on Windows');
  await openApp(page);
  await loadFile(page, 'audio/mov-unknown-first.mov');
  const r = await audioOutcome(page);
  console.log('unknown-first', JSON.stringify(r));
  expect(r.status).toBe('ok');
  await expect(page.getByTestId('audio-tracks')).toContainText('#1');
  const pcm = await exportAndCheck(page, 'unknown-first');
  expect(tonePower(pcm, 880)).toBeGreaterThan(tonePower(pcm, 220) * 10);
});

test('a video without an audio track is reported as such (not as unreadable)', async ({ page, browserName }) => {
  test.skip(noVideoEngine(browserName), 'no video playback in Playwright WebKit on Windows');
  await openApp(page);
  await loadFile(page, 'audio/mp4-no-audio.mp4');
  const r = await audioOutcome(page);
  expect(r.status).toBe('none');
  await expect(page.getByTestId('audio-none')).toHaveAttribute('aria-pressed', 'true');
});

test('long video: only a window is decoded and it follows the trim', async ({ page, browserName }) => {
  test.skip(noVideoEngine(browserName), 'no video playback in Playwright WebKit on Windows');
  await openApp(page);
  await loadFile(page, 'audio/long-6min.mp4');
  expect((await audioOutcome(page)).status).toBe('ok');
  await page.getByTestId('audio-diagnostics').locator('summary').click();
  await expect(page.getByTestId('audio-diagnostics')).toContainText('window');
  // Move the selection to 3:59.5 – the 1 s burst at 4:00 must land at 0.5 s in the export.
  // On a phone the time fields open from the timer button.
  if (!(await page.getByTestId('field-start').isVisible())) await page.getByTestId('fields-toggle').click();
  await page.getByTestId('field-start').fill('239.5');
  await page.getByTestId('field-end').fill('242.5');
  await page.getByTestId('field-end').press('Enter');
  // The kept window moves to start 15 s before the selection (224.5 s).
  await expect(page.getByTestId('audio-diagnostics')).toContainText('224.5', { timeout: 30_000 });
  expect((await audioOutcome(page)).status).toBe('ok');
  await exportAndCheck(page, 'long-window', 0.5);
});

// Sound taken from another video or file is decoded by the same engine (no video playback needed).
for (const c of [
  { file: 'audio/mp4-ac3.mp4', input: 'video-audio-input' },
  { file: 'audio/mkv-opus.mkv', input: 'video-audio-input' },
  { file: 'audio/mov-unknown-first.mov', input: 'video-audio-input' },
  { file: 'tone1500.wav', input: 'audio-file-input', onset: null },
]) {
  test(`imported sound is decoded and exported: ${c.file}`, async ({ page }) => {
    await openApp(page);
    await page.getByTestId('file-input').setInputFiles(fx('sticker.png'));
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    await page.getByTestId('tab-audio').click();
    await page.getByTestId(c.input).setInputFiles(fx(c.file));
    await expect(page.getByTestId('busy')).toHaveCount(0, { timeout: 120_000 });
    await expect(page.locator('[role=alert]')).toHaveCount(0);
    await openExport(page);
    await page.getByTestId('workflow-still').click();
    await runExport(page);
    const m4a = await saveDownload(page, 'download-m4a', 'import-' + c.file.replace(/\W+/g, '-'));
    const pcm = decodeAudio(m4a);
    if (c.onset === null) {
      expect(tonePower(pcm, 1500)).toBeGreaterThan(1e-3);
    } else {
      const onset = onsetTime(pcm);
      console.log(c.file, 'onset', onset);
      expect(onset).not.toBeNull();
      // M4A has no edit list, so AAC priming may delay it by ~21 ms.
      expect(Math.abs(onset! - 1)).toBeLessThan(0.06);
      expect(tonePower(pcm, 880)).toBeGreaterThan(1e-3);
    }
  });
}
