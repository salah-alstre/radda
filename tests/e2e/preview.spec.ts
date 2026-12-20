import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fx, openExport, runExport, saveDownload } from './helpers';
import { decodeAudio, probe, tonePower } from './media';

// Live preview sound and timeline dragging, under the browser's normal autoplay/gesture rules (the
// projects that run this file do not pass --autoplay-policy). Fixture: fixtures/timeline/*.mp4
// (`node scripts/make-timeline-fixtures.mjs`): every frame carries its index as a barcode and the
// sound is 300 Hz + 100 Hz per whole second, so the moment on screen and the moment heard are known.
//
// What this proves: the Web Audio output (measured right before the speakers) carries the selected
// moment's tone after a real tap, keeps its clock, survives an interruption with a working retry,
// respects mute and replacement, and that drags neither restart playback nor leave a wrong frame.
// What it cannot prove: that a phone speaker is audible (iPhone silent switch, volume, routing).

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');

/** Playwright's WebKit on Windows has no video playback and no Web Audio at all: those cases are skipped there (real Safari is not affected). */
const noVideoEngine = (browserName: string) => browserName === 'webkit' && process.platform === 'win32';
const noAudioEngine = noVideoEngine;
const CLIP = 'timeline/portrait-12s.mp4';
const toneAt = (sourceSec: number) => 300 + 100 * (Math.floor(sourceSec + 1e-6) % 10);

type Diag = { context: string; outputRms: number; clockAudio: number; clockUi: number; starts: number; issue: string | null };
const diag = (page: Page) => page.evaluate(() => (window as unknown as { __raddaPlayer: { diagnostics(): Diag } }).__raddaPlayer.diagnostics());
const spectrum = (page: Page) => page.evaluate(() => (window as unknown as { __raddaPlayer: { outputSpectrumPeak(): { hz: number; db: number } } }).__raddaPlayer.outputSpectrumPeak());
const state = (page: Page) =>
  page.evaluate(() => {
    const p = (window as unknown as { __raddaPlayer: { playing: boolean; t: number; time: number; trimStart: number; duration: number; starts: number; source: { video?: HTMLVideoElement } } }).__raddaPlayer;
    return { playing: p.playing, t: p.t, time: p.time, trimStart: p.trimStart, duration: p.duration, starts: p.starts, ct: p.source.video?.currentTime ?? null };
  });

async function open(page: Page, file: string) {
  await page.goto('/studio/?debug');
  await expect(page.getByTestId('try-example')).toBeVisible();
  await page.getByTestId('file-input').setInputFiles(fx(file));
  await expect(page.getByTestId('stage-canvas')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('busy')).toHaveCount(0, { timeout: 60_000 });
}

async function waitOriginal(page: Page) {
  await page.getByTestId('tab-audio').click();
  await expect(page.getByTestId('audio-ok')).toBeVisible({ timeout: 90_000 });
}

async function setSelection(page: Page, start: number, end: number) {
  const field = page.getByTestId('field-start');
  if (!(await field.isVisible())) await page.getByTestId('fields-toggle').click();
  await page.getByTestId('field-end').fill(String(end));
  await field.fill(String(start));
  await page.getByTestId('field-end').fill(String(end));
  await expect.poll(async () => {
    const s = await state(page);
    return Math.abs(s.trimStart - start) < 0.002 && Math.abs(s.duration - (end - start)) < 0.002;
  }).toBe(true);
}

/** The loudest frequency reaching the output, sampled until it is stable. */
async function heardHz(page: Page) {
  let last = { hz: 0, db: -Infinity };
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(60);
    last = await spectrum(page);
    if (last.db > -60) break;
  }
  return last;
}

/** Frame index shown by the preview video (barcode), read from the element the stage draws. */
const frameIndex = (page: Page) =>
  page.evaluate(() => {
    const v = (window as unknown as { __raddaPlayer: { source: { video: HTMLVideoElement } } }).__raddaPlayer.source.video;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(v, 0, 0);
    let n = 0;
    for (let k = 0; k < 10; k++) {
      const d = g.getImageData(8 + 34 * k + 14, 22, 1, 1).data;
      if (d[0] + d[1] + d[2] > 384) n |= 1 << k;
    }
    return n;
  });

async function drag(page: Page, testId: string, dxSec: number, opts: { steps?: number; hold?: number } = {}) {
  const track = (await page.getByTestId('timeline-track').boundingBox())!;
  const axis = Number(await page.getByTestId('timeline-track').getAttribute('data-axis'));
  const el = (await page.getByTestId(testId).boundingBox())!;
  const x0 = el.x + el.width / 2;
  const y0 = el.y + el.height / 2;
  const dx = (dxSec / axis) * track.width;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  const steps = opts.steps ?? 12;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x0 + (dx * i) / steps, y0);
    await page.waitForTimeout(16);
  }
  if (opts.hold) await page.waitForTimeout(opts.hold);
  await page.mouse.up();
}

test.describe('live preview sound', () => {
  test('normal gesture rules apply in this project', async ({ page, browserName }) => {
    test.skip(noAudioEngine(browserName), 'no Web Audio in this engine');
    // Read from a page script: Playwright's own evaluate() counts as a user gesture.
    await page.addInitScript(() =>
      addEventListener('load', () => {
        const active = navigator.userActivation?.hasBeenActive ?? null;
        const c = new AudioContext();
        void c.resume();
        setTimeout(() => ((window as unknown as { __gesture: unknown }).__gesture = { state: c.state, active }), 300);
      }),
    );
    await page.goto('/studio/');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __gesture?: unknown }).__gesture ?? null)).not.toBeNull();
    const g = await page.evaluate(() => (window as unknown as { __gesture: { state: string; active: boolean | null } }).__gesture);
    console.log(browserName, 'AudioContext.resume() without a gesture:', g);
    expect(g.state).not.toBe('running');
  });

  test('a real tap starts the selected moment of the original sound, with a running clock', async ({ page, browserName }) => {
    test.skip(noVideoEngine(browserName), 'no video playback in this engine');
    await open(page, CLIP);
    await waitOriginal(page);
    await setSelection(page, 3, 6);
    await page.getByTestId('play-toggle').click();
    await expect.poll(async () => (await state(page)).playing).toBe(true);
    const d0 = await diag(page);
    expect(d0.context).toBe('running');
    expect(d0.issue).toBeNull();
    const heard = await heardHz(page);
    const s0 = await state(page);
    console.log(browserName, 'heard', heard, 'at', s0.time);
    expect(Math.abs(heard.hz - toneAt(3 + s0.time))).toBeLessThan(30);
    expect((await diag(page)).outputRms).toBeGreaterThan(0.05);
    // Clock: audio and UI both advance with real time.
    const a = await diag(page);
    await page.waitForTimeout(500);
    const b = await diag(page);
    expect(b.clockUi - a.clockUi).toBeGreaterThan(0.3);
    expect(b.clockUi - a.clockUi).toBeLessThan(0.75);
    expect(b.clockAudio - a.clockAudio).toBeGreaterThan(0.3);
    await expect(page.getByTestId('sound-retry')).toHaveCount(0);
  });

  test('trimming while playing: no restarts during the drag, one resume, the new moment is heard', async ({ page, browserName }) => {
    test.skip(noVideoEngine(browserName), 'no video playback in this engine');
    await open(page, CLIP);
    await waitOriginal(page);
    await setSelection(page, 3, 6);
    await page.getByTestId('play-toggle').click();
    await expect.poll(async () => (await state(page)).playing).toBe(true);
    await page.waitForTimeout(200);
    const before = await state(page);
    await drag(page, 'trim-range', 1.0, { steps: 20 });
    // Exactly one start after release (no per-move restarts), at the new place.
    await expect.poll(async () => (await state(page)).playing).toBe(true);
    const after = await state(page);
    expect(after.starts - before.starts).toBe(1);
    expect(after.trimStart).toBeGreaterThan(3.8);
    expect(after.trimStart).toBeLessThan(4.2);
    const heard = await heardHz(page);
    const s = await state(page);
    expect(Math.abs(heard.hz - toneAt(s.trimStart + s.time))).toBeLessThan(30);
    // One undo step restores the previous selection.
    await page.getByTestId('play-toggle').click();
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await state(page)).trimStart).toBe(3);
  });

  test('an interruption offers tap-to-retry, which brings the sound back in sync', async ({ page, browserName }) => {
    test.skip(noVideoEngine(browserName), 'no video playback in this engine');
    await open(page, CLIP);
    await waitOriginal(page);
    await setSelection(page, 2, 7);
    await page.getByTestId('play-toggle').click();
    await expect.poll(async () => (await state(page)).playing).toBe(true);
    // What the phone does on a call or another app's sound: the context stops running.
    await page.evaluate(() => (window as unknown as { __raddaPlayer: { ctx: AudioContext } }).__raddaPlayer.ctx.suspend());
    await expect(page.getByTestId('sound-retry')).toBeVisible();
    const t1 = (await state(page)).time;
    await page.waitForTimeout(400);
    expect((await state(page)).time - t1).toBeGreaterThan(0.25); // the picture keeps going
    await page.getByTestId('sound-retry').click();
    await expect(page.getByTestId('sound-retry')).toHaveCount(0);
    expect((await diag(page)).context).toBe('running');
    const heard = await heardHz(page);
    const s = await state(page);
    expect(Math.abs(heard.hz - toneAt(2 + s.time))).toBeLessThan(30);
  });

  test('repeated taps and pause during start-up leave one clean playback', async ({ page, browserName }) => {
    test.skip(noVideoEngine(browserName), 'no video playback in this engine');
    await open(page, CLIP);
    await waitOriginal(page);
    const btn = page.getByTestId('play-toggle');
    for (let i = 0; i < 5; i++) await btn.click({ delay: 0 });
    await page.waitForTimeout(600);
    const s = await state(page);
    expect(s.playing).toBe(true);
    const d = await diag(page);
    expect(d.outputRms).toBeGreaterThan(0.05);
    // Only the last start's source node is alive: the level stays that of one tone (no doubling).
    expect(d.outputRms).toBeLessThan(0.45);
    await btn.click();
    await expect.poll(async () => (await state(page)).playing).toBe(false);
    await page.waitForTimeout(200);
    expect((await diag(page)).outputRms).toBeLessThan(0.001);
  });

  test('mute and replacement: silence is silent, a replacement is what is heard', async ({ page, browserName }) => {
    // An image source needs no video engine.
    test.skip(noAudioEngine(browserName), 'no Web Audio in this engine');
    await open(page, 'sticker.png');
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('audio-file-input').setInputFiles(fx('tone1500.wav'));
    await expect(page.getByTestId('busy')).toHaveCount(0, { timeout: 60_000 });
    await page.getByTestId('play-toggle').click();
    await expect.poll(async () => (await state(page)).playing).toBe(true);
    const heard = await heardHz(page);
    console.log(browserName, 'replacement heard', heard);
    expect(Math.abs(heard.hz - 1500)).toBeLessThan(30);
    await page.getByTestId('play-toggle').click();
    await page.getByTestId('audio-none').click();
    await page.getByTestId('play-toggle').click();
    await expect.poll(async () => (await state(page)).playing).toBe(true);
    await page.waitForTimeout(300);
    const d = await diag(page);
    expect(d.context).toBe('running');
    expect(d.outputRms).toBeLessThan(0.001);
    // Chosen silence is not reported as a problem.
    await expect(page.getByTestId('sound-retry')).toHaveCount(0);
  });
});

test.describe('timeline drags', () => {
  test('paused drags land on the released selection and show its frame', async ({ page, browserName }) => {
    test.skip(noVideoEngine(browserName), 'no video playback in this engine');
    await open(page, CLIP);
    await waitOriginal(page);
    await setSelection(page, 3, 6);
    // Whole range: the frame at the new start.
    await drag(page, 'trim-range', 1.5);
    await expect.poll(async () => (await state(page)).trimStart).toBeGreaterThan(4.3);
    await page.waitForTimeout(300);
    let s = await state(page);
    expect(Math.abs((await frameIndex(page)) / 30 - (s.trimStart + s.t))).toBeLessThan(1 / 30 + 0.001);
    // End handle: the frame at the new end stays on screen after release.
    await drag(page, 'trim-end', -0.8);
    await page.waitForTimeout(300);
    s = await state(page);
    expect(s.duration).toBeLessThan(2.4);
    expect(s.t).toBeGreaterThan(s.duration - 0.05);
    expect(Math.abs((await frameIndex(page)) / 30 - (s.trimStart + s.t))).toBeLessThan(1 / 30 + 0.001);
    // Start handle: the handle does not jump when grabbed (a tap without movement changes nothing).
    const before = s.trimStart;
    await drag(page, 'trim-start', 0, { steps: 1 });
    expect((await state(page)).trimStart).toBe(before);
  });

  test('releasing a playing drag near the end resumes once from the selection start', async ({ page, browserName }) => {
    test.skip(noVideoEngine(browserName), 'no video playback in this engine');
    await open(page, CLIP);
    await waitOriginal(page);
    await setSelection(page, 3, 8);
    await page.evaluate(() => (window as unknown as { __raddaPlayer: { seek(t: number): Promise<void> } }).__raddaPlayer.seek(4.85));
    await page.waitForTimeout(200);
    await page.getByTestId('play-toggle').click();
    await expect.poll(async () => (await state(page)).playing).toBe(true);
    const before = await state(page);
    await drag(page, 'trim-range', 0.8, { steps: 10 });
    await expect.poll(async () => (await state(page)).playing).toBe(true);
    const s = await state(page);
    expect(s.starts - before.starts).toBe(1);
    expect(s.time).toBeLessThan(1);
  });

  test('export of a trimmed selection carries the right tone at the right time, in sync with the picture', async ({ page, browserName }) => {
    test.skip(noVideoEngine(browserName), 'no video playback in this engine');
    test.skip(test.info().project.name.includes('phone'), 'export is covered on desktop projects');
    await open(page, CLIP);
    await waitOriginal(page);
    await setSelection(page, 3, 6);
    await openExport(page);
    await runExport(page);
    const file = await saveDownload(page, 'download-mp4', 'preview-trim');
    const pcm = decodeAudio(file);
    // Tone of each 100 ms window: 600 Hz during [0,1), 700 Hz during [1,2), 800 Hz during [2,3).
    const win = 4800;
    const dominant = (i0: number) => {
      const w = pcm.subarray(i0, i0 + win);
      return [600, 700, 800].map((f) => [f, tonePower(w, f)] as const).sort((a, b) => b[1] - a[1])[0][0];
    };
    expect(dominant(0.3 * 48000)).toBe(600);
    expect(dominant(1.4 * 48000)).toBe(700);
    expect(dominant(2.4 * 48000)).toBe(800);
    // Where 700 Hz takes over: within 25 ms of 1.0 s.
    let change = -1;
    for (let i = Math.round(0.8 * 48000); i < 1.2 * 48000; i += 240) {
      const w = pcm.subarray(i, i + 960);
      if (tonePower(w, 700) > tonePower(w, 600)) {
        change = (i + 480) / 48000;
        break;
      }
    }
    console.log('tone step at', change);
    expect(Math.abs(change - 1)).toBeLessThan(0.025);
    // Picture: the barcode of output frame k is source frame 90 + k (3.0 s at 30 fps).
    const v = probe(file).streams.find((x) => x.codec_type === 'video')!;
    const W = v.width!;
    const H = v.height!;
    const [n, d] = (v.r_frame_rate ?? '30/1').split('/').map(Number);
    const fps = n / d;
    const raw = execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-an', '-vf', 'format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 29 });
    const scale = Math.min(W / 360, H / 640);
    const ox = (W - 360 * scale) / 2;
    const oy = (H - 640 * scale) / 2;
    const frames = raw.length / (W * H);
    let checked = 0;
    for (const k of [0, Math.floor(frames / 2), frames - 1]) {
      let idx = 0;
      for (let b = 0; b < 10; b++) {
        const x = Math.round(ox + (8 + 34 * b + 14) * scale);
        const y = Math.round(oy + 22 * scale);
        if (raw[k * W * H + y * W + x] > 128) idx |= 1 << b;
      }
      const want = Math.round((3 + k / fps) * 30);
      console.log('frame', k, 'shows', idx, 'want', want);
      expect(Math.abs(idx - want)).toBeLessThanOrEqual(1);
      checked++;
    }
    expect(checked).toBe(3);
  });
});
