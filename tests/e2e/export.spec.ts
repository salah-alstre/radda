import { test, expect } from '@playwright/test';
import { statSync } from 'node:fs';
import { openApp, openExport, runExport, saveDownload, trackRequests, loadFile } from './helpers';
import { decodeAudio, flashTime, mp4Boxes, onsetTime, peak, probe, tonePower, containsBox, pngPixel } from './media';

test.describe.configure({ mode: 'serial' });

test('example exports a square H.264/AAC MP4 whose flash and beep align at 1 s', async ({ page }) => {
  const net = trackRequests(page);
  await openApp(page);
  await page.getByTestId('try-example').click();
  await openExport(page);
  await runExport(page);
  const file = await saveDownload(page, 'download-mp4', 'example');

  const p = probe(file);
  const v = p.streams.find((s) => s.codec_type === 'video')!;
  const a = p.streams.find((s) => s.codec_type === 'audio')!;
  expect(v.codec_name).toBe('h264');
  expect(v.pix_fmt).toBe('yuv420p');
  expect([v.width, v.height]).toEqual([512, 512]);
  expect(a.codec_name).toBe('aac');
  expect(Math.abs(parseFloat(p.format.duration) - 3)).toBeLessThan(0.1);
  // Fast start: moov before mdat.
  const boxes = mp4Boxes(file);
  expect(boxes.indexOf('moov')).toBeLessThan(boxes.indexOf('mdat'));
  // No source metadata beyond what the muxer writes.
  expect(Object.keys(p.format.tags ?? {}).filter((k) => !['major_brand', 'minor_version', 'compatible_brands', 'encoder'].includes(k))).toEqual([]);

  const flash = flashTime(file);
  const pcm = decodeAudio(file);
  const beep = onsetTime(pcm);
  console.log(`example: flash=${flash?.toFixed(3)} beep=${beep?.toFixed(3)} peak=${peak(pcm).toFixed(3)} size=${statSync(file).size}`);
  expect(flash).not.toBeNull();
  expect(beep).not.toBeNull();
  expect(Math.abs(flash! - 1)).toBeLessThan(0.1);
  expect(Math.abs(beep! - 1)).toBeLessThan(0.1);
  expect(Math.abs(flash! - beep!)).toBeLessThan(0.1);
  expect(net.external()).toEqual([]);
});

test('trimmed video keeps its original audio in sync', async ({ page }) => {
  await openApp(page);
  await loadFile(page, 'flash-beep.mp4');
  await page.getByTestId('field-start').fill('0.5');
  await page.getByTestId('field-end').fill('2.5');
  await openExport(page);
  await runExport(page);
  const file = await saveDownload(page, 'download-mp4', 'trim');
  const p = probe(file);
  expect(Math.abs(parseFloat(p.format.duration) - 2)).toBeLessThan(0.1);
  const flash = flashTime(file);
  const beep = onsetTime(decodeAudio(file));
  console.log(`trim: flash=${flash} beep=${beep}`);
  expect(Math.abs(flash! - 0.5)).toBeLessThan(0.1);
  expect(Math.abs(beep! - 0.5)).toBeLessThan(0.1);
});

test('replacement audio removes the original tone', async ({ page }) => {
  await openApp(page);
  await loadFile(page, 'tone440.mp4');
  await page.getByTestId('tab-audio').click();
  await page.getByTestId('audio-file-input').setInputFiles('fixtures/tone1500.wav');
  await expect(page.getByTestId('busy')).toHaveCount(0);
  await openExport(page);
  await runExport(page);
  const file = await saveDownload(page, 'download-mp4', 'replace');
  const pcm = decodeAudio(file);
  const p440 = tonePower(pcm, 440);
  const p1500 = tonePower(pcm, 1500);
  console.log(`replace: p440=${p440.toExponential(2)} p1500=${p1500.toExponential(2)}`);
  expect(p1500).toBeGreaterThan(1e-3);
  expect(p440 / p1500).toBeLessThan(1e-3);
});

test('transparent photo + Arabic text + microphone → PNG, M4A and MP4', async ({ page }) => {
  await openApp(page);
  await loadFile(page, 'sticker.png');
  await page.getByTestId('tab-text').click();
  await page.getByTestId('add-caption').click();
  await page.getByTestId('caption-input').fill('ضحكتني والله');
  await page.getByTestId('tab-audio').click();
  await page.getByTestId('record-start').click();
  await page.waitForTimeout(2200);
  await page.getByTestId('record-stop').click();
  await page.getByTestId('record-use').click();
  await expect(page.getByTestId('busy')).toHaveCount(0);
  await openExport(page);
  await page.getByTestId('workflow-still').click();
  await runExport(page);
  const png = await saveDownload(page, 'download-png', 'still');
  const m4a = await saveDownload(page, 'download-m4a', 'still');
  const mp4 = await saveDownload(page, 'download-mp4', 'still');
  // Same base name for the photo and the sound.
  expect(png.replace(/\.png$/, '')).toBe(m4a.replace(/\.m4a$/, ''));
  const pp = probe(png).streams[0];
  expect([pp.width, pp.height]).toEqual([512, 512]);
  expect(pp.pix_fmt).toBe('rgba');
  expect(pngPixel(png, 4, 4)[3]).toBe(0); // transparent corner
  expect(pngPixel(png, 256, 256)[3]).toBe(255); // opaque sticker body
  const pa = probe(m4a);
  expect(pa.streams[0].codec_name).toBe('aac');
  expect(pa.streams[0].channels).toBe(1);
  expect(containsBox(m4a, 'elst')).toBe(false);
  const mic = decodeAudio(m4a);
  console.log(`mic m4a: dur=${pa.format.duration} peak=${peak(mic).toFixed(3)} p700=${tonePower(mic, 700).toExponential(2)}`);
  expect(peak(mic)).toBeGreaterThan(0.05);
  const pv = probe(mp4);
  expect(pv.streams.find((s) => s.codec_type === 'video')!.width).toBe(512);
  expect(peak(decodeAudio(mp4))).toBeGreaterThan(0.05);
});

test('GIF with a sound effect', async ({ page }) => {
  await openApp(page);
  await loadFile(page, 'anim.gif');
  await page.getByTestId('tab-audio').click();
  await page.getByTestId('fx-pop').click();
  await openExport(page);
  await runExport(page);
  const file = await saveDownload(page, 'download-mp4', 'gif');
  const p = probe(file);
  expect(p.streams.find((s) => s.codec_type === 'video')!.codec_name).toBe('h264');
  const pcm = decodeAudio(file);
  expect(onsetTime(pcm)).not.toBeNull();
  expect(onsetTime(pcm)!).toBeLessThan(0.1);
  // The GIF animates: frames differ over time.
  const { frameLuma } = await import('./media');
  const l = frameLuma(file).map((f) => f.luma);
  expect(Math.max(...l) - Math.min(...l)).toBeGreaterThan(1);
});

test('advanced export: 512×512 animated WebP and mono Ogg Opus within limits', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('try-example').click();
  await openExport(page);
  await page.getByTestId('advanced').locator('summary').click();
  await page.getByTestId('advanced-run').click();
  await expect(page.getByTestId('advanced-done')).toBeVisible({ timeout: 150_000 });
  const webp = await saveDownload(page, 'download-webp', 'adv');
  const opus = await saveDownload(page, 'download-opus', 'adv');
  const report = JSON.parse(await page.getByTestId('advanced-report').innerText());
  console.log('advanced report', report);
  expect(report.withinLimits).toBe(true);
  expect(statSync(webp).size).toBeLessThanOrEqual(500 * 1024);
  expect(statSync(opus).size).toBeLessThanOrEqual(256 * 1024);
  const po = probe(opus);
  expect(po.streams[0].codec_name).toBe('opus');
  expect(po.streams[0].channels).toBe(1);
  expect(opus.endsWith('.opus')).toBe(true);
  expect(peak(decodeAudio(opus))).toBeGreaterThan(0.05);
});

test('cancel an export, then retry successfully', async ({ page }) => {
  await openApp(page);
  await loadFile(page, 'flash-beep.mp4');
  await openExport(page);
  // The local x264 encoder ("maximum quality") is slow enough that cancel always lands mid-job;
  // the hardware path can finish a 2 s clip before a click arrives.
  await page.getByTestId('preset-max').click();
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('export-progress')).toBeVisible();
  await page.getByTestId('export-cancel').click();
  await expect(page.getByTestId('export-error')).toContainText('أُلغيت');
  await page.getByTestId('export-retry').click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
});

test('silent result asks before exporting', async ({ page }) => {
  await openApp(page);
  await loadFile(page, 'sticker.png');
  await openExport(page);
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('silent-warning')).toBeVisible();
  await page.getByTestId('export-anyway').click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
});

test('erase brush removes pixels in the exported PNG; undo restores them', async ({ page }) => {
  await openApp(page);
  await loadFile(page, 'sticker.png');
  await page.getByTestId('tab-background').click();
  await page.getByTestId('tool-erase').click();
  const box = (await page.getByTestId('stage-canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx - 20, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 20, cy, { steps: 6 });
  await page.mouse.up();
  await page.getByTestId('tab-audio').click();
  await page.getByTestId('fx-beep').click();
  await openExport(page);
  await page.getByTestId('workflow-still').click();
  await runExport(page);
  const erased = await saveDownload(page, 'download-png', 'erase');
  expect(pngPixel(erased, 256, 256)[3]).toBe(0);
  expect(pngPixel(erased, 200, 160)[3]).toBe(255);
  await page.keyboard.press('Escape');
  // undo the effect selection and the stroke
  await page.getByTestId('undo').click();
  await page.getByTestId('undo').click();
  await openExport(page);
  await page.getByTestId('workflow-still').click();
  await page.getByTestId('export-run').click();
  await page.getByTestId('export-anyway').click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
  const restored = await saveDownload(page, 'download-png', 'undo');
  expect(pngPixel(restored, 256, 256)[3]).toBe(255);
});

test('low-memory mode exports a smaller, lower frame-rate MP4', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('try-example').click();
  await openExport(page);
  await page.getByTestId('export-sheet').getByRole('switch').click();
  await runExport(page);
  const file = await saveDownload(page, 'download-mp4', 'lowmem');
  const v = probe(file).streams.find((s) => s.codec_type === 'video')!;
  expect([v.width, v.height]).toEqual([384, 384]);
  expect(v.r_frame_rate).toBe('15/1');
  const beep = onsetTime(decodeAudio(file));
  expect(Math.abs(beep! - 1)).toBeLessThan(0.1);
});

// --- Radda 2.0 export engine -------------------------------------------------------------------

async function reopenExport(page: import('@playwright/test').Page) {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-sheet')).toHaveCount(0);
  await openExport(page);
}

test('presets: Maximum quality uses x264; Fast uses 24 fps; all are H.264 yuv420p with sync kept', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('try-example').click();
  for (const [preset, fps] of [['max', 30], ['fast', 24], ['balanced', 30]] as const) {
    await openExport(page);
    await page.getByTestId(`preset-${preset}`).click();
    await runExport(page);
    const info = page.getByTestId('export-info');
    const engine = await info.getAttribute('data-engine');
    if (preset === 'max') expect(engine).toMatch(/^ffmpeg/);
    const file = await saveDownload(page, 'download-mp4', `preset-${preset}`);
    const v = probe(file).streams.find((s) => s.codec_type === 'video')!;
    expect(v.codec_name).toBe('h264');
    expect(v.pix_fmt).toBe('yuv420p');
    const [num, den] = (v.r_frame_rate ?? '0/1').split('/').map(Number);
    expect(num / den).toBeCloseTo(fps, 0);
    const flash = flashTime(file);
    const beep = onsetTime(decodeAudio(file));
    console.log(`preset ${preset}: engine=${engine} flash=${flash} beep=${beep} size=${statSync(file).size}`);
    expect(Math.abs(flash! - 1)).toBeLessThan(0.05);
    expect(Math.abs(beep! - 1)).toBeLessThan(0.05);
    await page.keyboard.press('Escape');
  }
});

test('forced FFmpeg path still works (fallback when WebCodecs is missing)', async ({ page }) => {
  await page.goto('/studio/?encoder=ffmpeg');
  await page.getByTestId('try-example').click();
  await openExport(page);
  await runExport(page);
  expect(await page.getByTestId('export-info').getAttribute('data-engine')).toMatch(/^ffmpeg/);
  const file = await saveDownload(page, 'download-mp4', 'forced-ffmpeg');
  expect(Math.abs(onsetTime(decodeAudio(file))! - 1)).toBeLessThan(0.1);
});

test('consecutive exports: unchanged result is reused, a change re-encodes, cancel then retry works', async ({ page }) => {
  await openApp(page);
  await loadFile(page, 'flash-beep.mp4');
  await openExport(page);
  await runExport(page);
  await expect(page.getByTestId('export-reused')).toHaveCount(0);
  await reopenExport(page);
  await runExport(page);
  await expect(page.getByTestId('export-reused')).toBeVisible();
  // Change something: a real re-encode happens.
  await page.keyboard.press('Escape');
  await page.getByTestId('field-end').fill('2');
  await openExport(page);
  // The local x264 encoder ("maximum quality") is slow enough that cancel always lands mid-job;
  // the hardware path can finish a 2 s clip before a click arrives.
  await page.getByTestId('preset-max').click();
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('export-progress')).toBeVisible();
  await page.getByTestId('export-cancel').click();
  await expect(page.getByTestId('export-sheet')).toBeVisible(); // the cancelled job shows its note inside the sheet
  await reopenExport(page);
  await runExport(page);
  await expect(page.getByTestId('export-reused')).toHaveCount(0);
  const file = await saveDownload(page, 'download-mp4', 'after-cancel');
  expect(Math.abs(parseFloat(probe(file).format.duration) - 2)).toBeLessThan(0.1);
});
