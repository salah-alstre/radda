import { test, expect, type Page } from '@playwright/test';
import { openApp, loadFile, openExport, saveDownload } from './helpers';
import { decodeAudio, onsetTime, tonePower } from './media';

// Phase 5: sound layers, mute/solo, split/delete, timeline moves, pitch/voice effects — all
// checked in the decoded export, which is rendered by the same mixer the preview plays.

const SR = 48000;
const slice = (pcm: Float32Array, a: number, b: number) => pcm.subarray(Math.round(a * SR), Math.round(b * SR));
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / Math.max(1, x.length));

async function seek(page: Page, seconds: number) {
  const tr = page.getByTestId('timeline-track');
  const box = (await tr.boundingBox())!;
  const axis = parseFloat((await tr.getAttribute('data-axis'))!);
  // The ruler row at the top of the track seeks without touching the trim handles.
  await page.mouse.click(box.x + (seconds / axis) * box.width, box.y + 8);
  await expect(page.getByTestId('playhead-time')).toContainText(`0:0${Math.floor(seconds)}`);
}
async function exportAudio(page: Page, prefix: string) {
  await page.keyboard.press('Escape');
  await openExport(page);
  await page.getByTestId('export-run').click();
  const anyway = page.getByTestId('export-anyway');
  const done = page.getByTestId('export-done');
  await expect(anyway.or(done).or(page.getByTestId('export-progress'))).toBeVisible({ timeout: 30_000 });
  if (await anyway.isVisible()) await anyway.click();
  await expect(done).toBeVisible({ timeout: 150_000 });
  const f = await saveDownload(page, 'download-mp4', prefix);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-sheet')).toBeHidden();
  return decodeAudio(f);
}

test.describe('audio studio', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop flows');

  test('an effect is layered over the main sound at the playhead; mute and solo reach the export', async ({ page }) => {
    test.setTimeout(240_000);
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('audio-file-input').setInputFiles('fixtures/tone1500.wav');
    await expect(page.getByTestId('busy')).toHaveCount(0);
    await seek(page, 1);
    await page.getByTestId('fx-beep').click();
    await expect(page.getByTestId('sound-layer')).toHaveCount(2);
    await expect(page.getByTestId('sound-track')).toHaveCount(1);
    const both = await exportAudio(page, 'layers');
    const beepAt = onsetTime(Float32Array.from(both).map((v, i) => (i < SR * 0.5 ? 0 : v)));
    console.log('layers: 1500 power', tonePower(both, 1500).toExponential(2), 'beep(1k) in 1.0–1.15', tonePower(slice(both, 1.02, 1.13), 1000).toExponential(2));
    expect(tonePower(slice(both, 0.2, 0.9), 1500)).toBeGreaterThan(1e-3);
    expect(tonePower(slice(both, 1.02, 1.13), 1000)).toBeGreaterThan(1e-3);
    expect(tonePower(slice(both, 0.2, 0.9), 1000)).toBeLessThan(1e-5);
    expect(beepAt).not.toBeNull();

    // Mute the main sound: only the beep is left.
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('sound-mute').first().click();
    const muted = await exportAudio(page, 'layers-muted');
    expect(tonePower(slice(muted, 0.2, 0.9), 1500)).toBeLessThan(1e-6);
    expect(tonePower(slice(muted, 1.02, 1.13), 1000)).toBeGreaterThan(1e-3);
    // Solo the main sound instead: the beep goes silent.
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('sound-mute').first().click();
    await page.getByTestId('sound-solo').first().click();
    const solo = await exportAudio(page, 'layers-solo');
    expect(tonePower(slice(solo, 1.02, 1.13), 1000)).toBeLessThan(1e-5);
    expect(tonePower(slice(solo, 0.2, 0.9), 1500)).toBeGreaterThan(1e-3);
  });

  test('split at the playhead, delete the second part, and move a layer in the timeline', async ({ page }) => {
    test.setTimeout(240_000);
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('audio-file-input').setInputFiles('fixtures/tone1500.wav');
    await expect(page.getByTestId('busy')).toHaveCount(0);
    await seek(page, 1.5);
    await page.getByTestId('sound-split').click();
    await expect(page.getByTestId('sound-layer')).toHaveCount(2);
    const split = await exportAudio(page, 'split');
    // Splitting alone changes nothing that is heard.
    expect(rms(slice(split, 1.3, 1.45))).toBeGreaterThan(0.1);
    expect(rms(slice(split, 1.55, 2.5))).toBeGreaterThan(0.1);
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('sound-delete').nth(1).click();
    await expect(page.getByTestId('sound-layer')).toHaveCount(1);
    const cut = await exportAudio(page, 'split-deleted');
    expect(rms(slice(cut, 0.2, 1.4))).toBeGreaterThan(0.1);
    expect(rms(slice(cut, 1.6, 2.8))).toBeLessThan(0.01);

    // A beep layer dragged later in the timeline plays later in the file.
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('fx-beep').click(); // at the playhead (1.5 s)
    const bar = page.getByTestId('sound-track');
    const b = (await bar.boundingBox())!;
    const axis = parseFloat((await page.getByTestId('timeline-track').getAttribute('data-axis'))!);
    const track = (await page.getByTestId('timeline-track').boundingBox())!;
    const pxPerS = track.width / axis;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + pxPerS * 0.8, b.y + b.height / 2, { steps: 6 });
    await page.mouse.up();
    const moved = await exportAudio(page, 'moved');
    expect(tonePower(slice(moved, 1.52, 1.62), 1000)).toBeLessThan(1e-5);
    expect(tonePower(slice(moved, 2.32, 2.42), 1000)).toBeGreaterThan(1e-3);
  });

  test('pitch and voice effects are in the export, and the project keeps them after a reload', async ({ page }) => {
    test.setTimeout(240_000);
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('audio-file-input').setInputFiles('fixtures/tone1500.wav');
    await expect(page.getByTestId('busy')).toHaveCount(0);
    await page.getByTestId('sec-speed').locator('summary').click();
    await page.getByRole('slider', { name: /طبقة الصوت|Pitch/ }).fill('-12');
    await page.getByTestId('sec-voice').locator('summary').click();
    await page.getByTestId('voice-echo').click();
    await expect(page.getByTestId('voice-echo')).toHaveAttribute('aria-pressed', 'true');
    const pcm = await exportAudio(page, 'pitch');
    const p750 = tonePower(slice(pcm, 0.3, 2.5), 750);
    const p1500 = tonePower(slice(pcm, 0.3, 2.5), 1500);
    console.log('pitch -12: p750', p750.toExponential(2), 'p1500', p1500.toExponential(2));
    expect(p750).toBeGreaterThan(p1500 * 20);

    await page.getByTestId('save').click();
    await expect(page.getByText(/تم الحفظ|Saved on/).first()).toBeVisible();
    await page.reload();
    await page.getByTestId('open-library').click();
    await page.getByTestId('library-open').first().click();
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('sec-voice').locator('summary').click().catch(() => undefined);
    await expect(page.getByTestId('voice-echo')).toHaveAttribute('aria-pressed', 'true');
    const again = await exportAudio(page, 'pitch-reloaded');
    expect(tonePower(slice(again, 0.3, 2.5), 750)).toBeGreaterThan(tonePower(slice(again, 0.3, 2.5), 1500) * 20);
  });
});
