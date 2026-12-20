import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { openApp, loadFile, openExport, saveDownload } from './helpers';
import { ffmpegPath, pngRaw, probe } from './media';

// Phase 4: fonts (bundled + imported), styles, spacing, text box, timing and animation.

async function exportStill(page: Page, prefix: string) {
  await page.keyboard.press('Escape');
  await openExport(page);
  await page.getByTestId('workflow-still').click();
  await page.getByTestId('export-run').click();
  const anyway = page.getByTestId('export-anyway');
  const done = page.getByTestId('export-done');
  await expect(anyway.or(done)).toBeVisible({ timeout: 60_000 });
  if (await anyway.isVisible()) await anyway.click();
  await expect(done).toBeVisible({ timeout: 120_000 });
  const f = await saveDownload(page, 'download-png', prefix);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-sheet')).toBeHidden();
  return f;
}
async function stageRgba(page: Page): Promise<Buffer> {
  const b64 = await page.getByTestId('stage-canvas').evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let s = '';
    for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode(...d.subarray(i, i + 0x8000));
    return btoa(s);
  });
  return Buffer.from(b64, 'base64');
}
const meanDiff = (a: Buffer, b: Buffer) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
};
const open = async (page: Page, sec: string) => {
  const d = page.getByTestId(sec);
  if (!(await d.evaluate((e) => (e as HTMLDetailsElement).open))) await d.locator('summary').click();
};
async function addText(page: Page, text: string) {
  await page.getByTestId('tab-text').click();
  await page.getByTestId('add-caption').click();
  await page.getByTestId('caption-input').fill(text);
}

/** Ink components (alpha > 128, 8-connected) and ink width inside rows [y0, y1). */
function inkShape(rgba: Buffer, y0: number, y1: number, W = 512) {
  const H = y1 - y0;
  const on = new Uint8Array(W * H);
  let minX = W;
  let maxX = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (rgba[((y + y0) * W + x) * 4 + 3] > 128) {
        on[y * W + x] = 1;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
      }
  let comps = 0;
  const stack: number[] = [];
  for (let i = 0; i < on.length; i++) {
    if (on[i] !== 1) continue;
    comps++;
    on[i] = 2;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop()!;
      const px = p % W;
      const py = (p - px) / W;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const q = ny * W + nx;
          if (on[q] === 1) {
            on[q] = 2;
            stack.push(q);
          }
        }
    }
  }
  return { comps, width: maxX - minX + 1 };
}

test.describe('typography', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop flows');

  test('fonts, gradient, shadow, glow, text box, spacing and alignment: export equals preview', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await addText(page, 'سلام عليكم\nيا جماعة');
    await page.getByTestId('font-cairo').click();
    await page.getByTestId('text-italic').click();
    await page.getByTestId('fill-gradient').click();
    await open(page, 'sec-outline');
    await page.getByRole('switch', { name: /ظل النص|Text shadow/ }).click();
    await page.getByRole('switch', { name: /توهج النص|Text glow/ }).click();
    await open(page, 'sec-spacing');
    await page.getByRole('slider', { name: /تباعد الحروف|Letter spacing/ }).fill('0.3');
    await page.getByRole('slider', { name: /تباعد الأسطر|Line spacing/ }).fill('1.5');
    await page.getByTestId('talign-right').click();
    await open(page, 'sec-box');
    await page.getByRole('switch', { name: /صندوق خلف النص|Box behind/ }).click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const preview = await stageRgba(page);
    const png = await exportStill(page, 'typography');
    const d = meanDiff(preview, pngRaw(png));
    console.log('typography preview vs export mean', d);
    expect(d).toBeLessThan(0.5);
  });

  test('Arabic letter spacing stretches joins instead of cutting letters apart', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await addText(page, 'محمد'); // م ح م د: three joins, no dots
    await page.getByRole('slider', { name: /^(الحجم|Size)/ }).fill('0.14');
    await open(page, 'sec-outline');
    await page.getByTestId('sec-outline').getByRole('slider').first().fill('0');
    await open(page, 'sec-spacing');
    await page.getByTestId('align-top').click();
    // The text sits at the top; the picture starts at y≈128 in the 512 output.
    const tight = inkShape(pngRaw(await exportStill(page, 'kashida-0')), 0, 120);
    await page.getByTestId('layer-row').first().locator('button').first().click();
    await page.getByRole('slider', { name: /تباعد الحروف|Letter spacing/ }).fill('0.5');
    const wide = inkShape(pngRaw(await exportStill(page, 'kashida-50')), 0, 120);
    console.log('kashida', JSON.stringify({ tight, wide }));
    expect(tight.comps).toBe(1); // one connected word
    expect(wide.width).toBeGreaterThan(tight.width * 1.3);
    // Same pieces of ink: no letter got separated from its neighbour.
    expect(wide.comps).toBe(tight.comps);
  });

  test('timed, animated text on a still picture is exported as moving frames', async ({ page }) => {
    test.setTimeout(200_000);
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await addText(page, 'هاها');
    await page.getByRole('slider', { name: /^(الحجم|Size)/ }).fill('0.16');
    await open(page, 'sec-timing');
    await page.getByTestId('layer-end').fill('2');
    await page.getByTestId('layer-start').fill('1');
    await page.getByTestId('anim-in-fade').click();
    await expect(page.getByTestId('layer-track')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await openExport(page);
    // The picture has no sound: confirm the silent sticker, then wait for the file.
    await page.getByTestId('export-run').click();
    const anyway = page.getByTestId('export-anyway');
    await expect(anyway.or(page.getByTestId('export-progress'))).toBeVisible({ timeout: 30_000 });
    if (await anyway.isVisible()) await anyway.click();
    await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
    const mp4 = await saveDownload(page, 'download-mp4', 'timed-text');
    const v = probe(mp4).streams.find((s) => s.codec_type === 'video')!;
    const [n, dd] = v.r_frame_rate!.split('/').map(Number);
    const fps = n / dd;
    // Mean luma of the bottom band (where the first text layer sits) per frame.
    const buf = execFileSync(ffmpegPath, ['-v', 'error', '-i', mp4, '-an', '-vf', 'crop=512:120:0:392,scale=64:15,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 28 });
    const per = 64 * 15;
    const luma = (t: number) => {
      const i = Math.min(Math.floor(t * fps), buf.length / per - 1);
      let s = 0;
      for (let k = 0; k < per; k++) s += buf[i * per + k];
      return s / per;
    };
    const before = luma(0.5);
    const during = luma(1.6);
    const fading = luma(1.1);
    const after = luma(2.5);
    console.log('timed text luma', { before, fading, during, after });
    expect(Math.abs(luma(0.2) - before)).toBeLessThan(1);
    expect(Math.abs(during - before)).toBeGreaterThan(4);
    expect(Math.abs(after - before)).toBeLessThan(1);
    // Mid-fade sits between hidden and fully shown.
    expect((fading - before) * (during - fading)).toBeGreaterThan(0);
  });

  test('dragging a layer bar in the timeline changes when it appears', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('try-example').click();
    const bar = page.getByTestId('layer-track').first();
    await expect(bar).toBeVisible();
    const h = (await page.getByTestId('layer-track-start').first().boundingBox())!;
    const track = (await page.getByTestId('timeline-track').boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + track.width * 0.15, h.y + h.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(page.getByTestId('tab-text')).toHaveAttribute('aria-selected', 'true');
    await open(page, 'sec-timing');
    const start = parseFloat(await page.getByTestId('layer-start').inputValue());
    console.log('layer start after drag', start);
    expect(start).toBeGreaterThan(0.3);
    // Undo restores the whole-duration layer in one step.
    await page.getByTestId('undo').click();
    await expect(page.getByTestId('layer-start')).toHaveValue('0');
  });

  test('an imported font renders, is saved with the project and comes back after reload', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await addText(page, 'RADDA!');
    // Junk named like a font is rejected with a clear message.
    await page.getByTestId('font-input').setInputFiles({ name: 'broken.ttf', mimeType: 'font/ttf', buffer: Buffer.from('not a font at all') });
    await expect(page.getByText(/ليس خطاً|not a font/).first()).toBeVisible();
    const before = await stageRgba(page);
    await page.getByTestId('font-input').setInputFiles(resolve('node_modules/@fontsource/bangers/files/bangers-latin-400-normal.woff2'));
    const mine = page.locator('[data-testid^="font-"][role="radio"][aria-checked="true"]');
    await expect(mine).toContainText('bangers-latin-400-normal');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const withFont = await stageRgba(page);
    expect(meanDiff(before, withFont)).toBeGreaterThan(0.05); // the letters changed shape
    await page.getByTestId('save').click();
    await expect(page.getByText(/تم الحفظ|Saved on/).first()).toBeVisible();
    await page.reload();
    await page.getByTestId('open-library').click();
    await page.getByTestId('library-open').first().click();
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    await expect.poll(async () => meanDiff(withFont, await stageRgba(page)), { timeout: 10_000 }).toBeLessThan(0.05);
  });
});
