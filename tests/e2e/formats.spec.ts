import { test, expect, type Page } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';
import { openApp, loadFile, openExport, saveDownload } from './helpers';
import { decodeAudio, pngPixel, pngRaw, probe, tonePower } from './media';

// Phase 7: every export format, its spec panel, the final preview (the file itself), re-export
// without re-encoding and the recent-exports list.

const SR = 48000;

async function pick(page: Page, workflow: string) {
  await openExport(page);
  await page.getByTestId(`workflow-${workflow}`).click();
}
async function exportNow(page: Page) {
  await page.getByTestId('export-run').click();
  const anyway = page.getByTestId('export-anyway');
  const done = page.getByTestId('export-done');
  await expect(anyway.or(done).or(page.getByTestId('export-progress'))).toBeVisible({ timeout: 30_000 });
  if (await anyway.isVisible()) await anyway.click();
  await expect(done).toBeVisible({ timeout: 150_000 });
}
async function closeSheet(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-sheet')).toBeHidden();
}

test.describe('export formats', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop flows');

  test('photo sticker: transparent PNG, static WebP and sound-only files match their spec', async ({ page }) => {
    test.setTimeout(240_000);
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('audio-file-input').setInputFiles('fixtures/tone1500.wav');
    await expect(page.getByTestId('busy')).toHaveCount(0);

    // PNG
    await pick(page, 'png');
    await expect(page.getByTestId('export-spec')).toContainText('512×512');
    await exportNow(page);
    await expect(page.getByTestId('final-preview')).toHaveAttribute('data-type', 'image/png');
    const png = await saveDownload(page, 'download-png', 'fmt');
    const p = probe(png).streams[0];
    expect([p.width, p.height]).toEqual([512, 512]);
    expect(pngPixel(png, 2, 2)[3]).toBe(0); // transparent corner
    // Same settings again: the same file, no re-encoding.
    await page.getByTestId('export-another').click();
    await page.getByTestId('workflow-png').click();
    await page.getByTestId('export-run').click();
    await expect(page.getByTestId('export-reused')).toBeVisible();

    // Static WebP ≤ 100 KB
    await page.getByTestId('export-another').click();
    await page.getByTestId('workflow-webp').click();
    await expect(page.getByTestId('export-spec')).toContainText('100');
    await exportNow(page);
    await expect(page.getByTestId('final-preview')).toHaveAttribute('data-type', 'image/webp');
    const webp = await saveDownload(page, 'download-webp', 'fmt');
    const wb = readFileSync(webp);
    expect(wb.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(wb.subarray(8, 12).toString('latin1')).toBe('WEBP');
    expect(wb.length).toBeLessThanOrEqual(100 * 1024);
    const ws = probe(webp).streams[0];
    expect([ws.width, ws.height]).toEqual([512, 512]);
    await expect(page.getByTestId('webp-info')).toContainText(/within the limit|ضمن الحد/);

    // Sound only, three formats, each decoded.
    for (const fmt of ['m4a', 'opus', 'wav'] as const) {
      await page.getByTestId('export-another').click();
      await page.getByTestId('workflow-audio').click();
      await page.getByTestId(`audio-format-${fmt}`).click();
      await expect(page.getByTestId('export-spec')).toContainText(fmt === 'm4a' ? 'AAC' : fmt === 'opus' ? 'Opus' : 'PCM');
      await exportNow(page);
      await expect(page.getByTestId('final-preview')).toHaveAttribute('data-type', /audio/);
      const f = await saveDownload(page, `download-${fmt}`, 'fmt');
      const a = probe(f);
      const st = a.streams.find((x) => x.codec_type === 'audio')!;
      expect(st.codec_name).toBe(fmt === 'm4a' ? 'aac' : fmt === 'opus' ? 'opus' : 'pcm_s16le');
      expect(st.channels).toBe(1);
      expect(Math.abs(parseFloat(a.format.duration) - 3)).toBeLessThan(0.1);
      const pcm = decodeAudio(f);
      expect(tonePower(pcm.subarray(SR * 0.5, SR * 2.5), 1500)).toBeGreaterThan(1e-3);
      if (fmt === 'wav') expect(statSync(f).size).toBe(44 + 3 * SR * 2);
      console.log('audio', fmt, statSync(f).size, 'bytes');
    }

    // Every export of this visit is listed, newest first, and can be saved again.
    await expect(page.getByTestId('recent-export')).toHaveCount(5); // png (reused counts once), webp, m4a, opus, wav
    await page.getByTestId('recent-exports').locator('summary').click();
    await expect(page.getByTestId('recent-export').first()).toContainText('.wav');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('recent-download').last().click()]);
    expect(dl.suggestedFilename()).toMatch(/\.png$/);
    await closeSheet(page);
  });

  test('moving sticker: animated WebP, PNG of the frame at the playhead, pack assets with tray icon', async ({ page }) => {
    test.setTimeout(300_000);
    await openApp(page);
    await page.getByTestId('try-example').click(); // bouncing example, bright flash at 1.0 s
    await expect(page.getByTestId('stage-canvas')).toBeVisible();

    await pick(page, 'awebp');
    await expect(page.getByTestId('export-spec')).toContainText('500');
    await exportNow(page);
    const info = page.getByTestId('webp-info');
    const frames = Number(await info.getAttribute('data-frames'));
    const bytes = Number(await info.getAttribute('data-bytes'));
    console.log('animated webp', { frames, bytes, fps: await info.getAttribute('data-fps') });
    expect(frames).toBeGreaterThanOrEqual(24);
    expect(bytes).toBeLessThanOrEqual(500 * 1024);
    const aw = readFileSync(await saveDownload(page, 'download-webp', 'fmt-anim'));
    expect(aw.includes(Buffer.from('ANIM', 'latin1'))).toBe(true);
    expect(aw.length).toBe(bytes);
    await closeSheet(page);

    // PNG at two playhead positions: the sticker moves, so the pictures differ.
    const shots: Buffer[] = [];
    for (const at of [0.1, 1.5]) {
      const tr = page.getByTestId('timeline-track');
      const box = (await tr.boundingBox())!;
      const axis = parseFloat((await tr.getAttribute('data-axis'))!);
      await page.mouse.click(box.x + (at / axis) * box.width, box.y + 8);
      await pick(page, 'png');
      await expect(page.getByTestId('export-spec')).toContainText(/\d\.\d\d/);
      await exportNow(page);
      shots.push(pngRaw(await saveDownload(page, 'download-png', `fmt-at${at}`)));
      await closeSheet(page);
    }
    let diff = 0;
    for (let i = 0; i < shots[0].length; i += 4) diff += Math.abs(shots[0][i + 3] - shots[1][i + 3]);
    console.log('png alpha difference between playhead positions', diff);
    expect(diff).toBeGreaterThan(100_000);

    // Pack assets now include a 96×96 tray icon within 50 KB.
    await openExport(page);
    await page.getByTestId('advanced').locator('summary').click();
    await page.getByTestId('advanced-run').click();
    await expect(page.getByTestId('advanced-done')).toBeVisible({ timeout: 200_000 });
    const report = JSON.parse(await page.getByTestId('advanced-report').innerText());
    expect(report.withinLimits).toBe(true);
    expect(report.trayBytes).toBeLessThanOrEqual(50 * 1024);
    const tray = await saveDownload(page, 'download-png', 'fmt-tray');
    const ts = probe(tray).streams[0];
    expect([ts.width, ts.height]).toEqual([96, 96]);
  });
});
