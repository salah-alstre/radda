import { test, expect, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { openApp, loadFile, openExport, saveDownload, OUT } from './helpers';
import { pngPixel, pngRaw } from './media';

// Phase 3: automatic background removal, soft eraser, crop, adjustments/effects, backgrounds,
// shapes/emojis with opacity — and preview/export parity for all of it.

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
function diff(a: Buffer, b: Buffer) {
  let sum = 0;
  let big = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    sum += d;
    if (d > 16) big++;
  }
  return { mean: sum / a.length, bigRatio: big / a.length };
}
const slider = (page: Page, label: RegExp) => page.getByRole('slider', { name: label });

test.describe('visual editing', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop flows');

  test('automatic background removal keeps the subject, clears the backdrop, and is undoable', async ({ page }, info) => {
    test.setTimeout(240_000);
    await openApp(page);
    await loadFile(page, 'photo-object.jpg');
    await page.getByTestId('tab-background').click();
    const t0 = Date.now();
    await page.getByTestId('auto-remove').click();
    await expect(page.getByTestId('auto-remove-done')).toBeVisible({ timeout: 180_000 });
    const ms = Date.now() - t0;
    const note = await page.getByTestId('auto-remove-done').textContent();
    console.log(`auto-remove ${info.project.name}: ${ms} ms (${note})`);
    writeFileSync(`${OUT}/segment-${info.project.name}.txt`, `${ms}\n${note}\n`);
    // 640×480 fitted into 512: scale 0.8, top offset 64. Disc centre (300,250) → (240,264).
    const png = await exportStill(page, 'auto-remove');
    expect(pngPixel(png, 240, 264)[3]).toBe(255);
    expect(pngPixel(png, 240, 264)[0]).toBeGreaterThan(180); // the red-orange subject
    expect(pngPixel(png, 30, 100)[3]).toBe(0); // backdrop removed
    expect(pngPixel(png, 480, 400)[3]).toBe(0);
    await page.getByTestId('undo').click();
    const back = await exportStill(page, 'auto-remove-undo');
    expect(pngPixel(back, 30, 100)[3]).toBe(255);
  });

  test('video sources explain that automatic removal is for still pictures only', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Windows WebKit has no video playback');
    await openApp(page);
    await loadFile(page, 'flash-beep.mp4');
    await page.getByTestId('tab-background').click();
    await expect(page.getByTestId('auto-remove-still-only')).toBeVisible();
    await expect(page.getByTestId('auto-remove')).toHaveCount(0);
  });

  test('soft eraser leaves partial alpha at the stroke edge', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'photo-object.jpg');
    await page.getByTestId('tab-background').click();
    await page.getByTestId('tool-erase').click();
    await slider(page, /صلابة|hardness/i).fill('0');
    const box = (await page.getByTestId('stage-canvas').boundingBox())!;
    const y = box.y + (150 / 512) * box.height;
    await page.mouse.move(box.x + (60 / 512) * box.width, y);
    await page.mouse.down();
    await page.mouse.move(box.x + (200 / 512) * box.width, y, { steps: 10 });
    await page.mouse.up();
    const png = await exportStill(page, 'soft-erase');
    const alphas = [];
    for (let dy = 0; dy <= 30; dy += 2) alphas.push(pngPixel(png, 130, 150 + dy)[3]);
    // Some pixels on the way out of the stroke are neither fully erased nor untouched.
    expect(alphas.some((a) => a > 10 && a < 245)).toBe(true);
    expect(alphas[alphas.length - 1]).toBe(255);
  });

  test('square crop fills the sticker with the chosen part', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'photo-object.jpg');
    const before = await exportStill(page, 'crop-before');
    expect(pngPixel(before, 256, 10)[3]).toBe(0); // letterbox above a 4:3 photo
    await page.getByTestId('tab-image').click();
    await page.getByTestId('crop-start').click();
    await expect(page.getByTestId('crop-editor')).toBeVisible();
    await page.getByRole('radio', { name: /مربع|Square/ }).click();
    await page.getByTestId('crop-apply').click();
    await expect(page.getByTestId('crop-active')).toBeVisible();
    const after = await exportStill(page, 'crop-after');
    expect(pngPixel(after, 256, 10)[3]).toBe(255); // square crop fills the square
    // Disc centre (300,250) in the 480×480 crop starting at x=80 → (220,250)·512/480.
    const p = pngPixel(after, Math.round((220 * 512) / 480), Math.round((250 * 512) / 480));
    expect(p[0]).toBeGreaterThan(180);
    expect(p[2]).toBeLessThan(90);
    // Dragging a corner narrows the crop further.
    await page.getByTestId('crop-start').click();
    await page.getByRole('radio', { name: /حر|Free/ }).click();
    const se = (await page.getByTestId('crop-se').boundingBox())!;
    await page.mouse.move(se.x + se.width / 2, se.y + se.height / 2);
    await page.mouse.down();
    await page.mouse.move(se.x - 60, se.y - 40, { steps: 5 });
    await page.mouse.up();
    await page.getByTestId('crop-apply').click();
    const crop = await page.evaluate(() => document.querySelector('[data-testid=crop-active]') !== null);
    expect(crop).toBe(true);
  });

  test('filters, shadow, glow, gradient background, shapes and emojis: export equals preview', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await page.getByTestId('tab-effects').click();
    await page.getByTestId('preset-vintage').click();
    await page.getByRole('switch', { name: /ظل|Shadow/ }).click();
    await page.getByRole('switch', { name: /توهج|Glow/ }).click();
    await page.getByTestId('tab-background').click();
    await page.getByTestId('bg-gradient').click();
    await page.getByTestId('tab-elements').click();
    for (const s of ['bubble', 'star', 'heart', 'arrow', 'marks']) await page.getByTestId(`add-shape-${s}`).click();
    await page.getByTestId('add-emoji-😂').click();
    await slider(page, /الشفافية|Opacity/).fill('0.5');
    await page.keyboard.press('Escape');
    const preview = await stageRgba(page);
    const png = await exportStill(page, 'effects');
    const d = diff(preview, pngRaw(png));
    console.log('effects preview vs export', JSON.stringify(d));
    expect(d.mean).toBeLessThan(0.5);
    expect(d.bigRatio).toBeLessThan(0.002);
    // The gradient background makes every pixel opaque.
    expect(pngPixel(png, 2, 2)[3]).toBe(255);
    await expect(page.getByTestId('layer-row')).toHaveCount(0); // layer list lives in Text/Layers
    await page.getByTestId('tab-layers').click();
    await expect(page.getByTestId('layer-row')).toHaveCount(6);
  });

  test('picture opacity and a custom background image reach the export', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await page.getByTestId('tab-image').click();
    await slider(page, /الشفافية|Opacity/).fill('0.5');
    const half = await exportStill(page, 'opacity');
    const a = pngPixel(half, 256, 256)[3];
    expect(a).toBeGreaterThan(110);
    expect(a).toBeLessThan(145);
    await page.getByTestId('tab-background').click();
    await page.getByTestId('bg-image-input').setInputFiles('fixtures/photo-object.jpg');
    await expect(page.getByTestId('bg-image')).toHaveAttribute('aria-checked', 'true');
    const withBg = await exportStill(page, 'bg-image');
    expect(pngPixel(withBg, 4, 4)[3]).toBe(255);
    const corner = pngPixel(withBg, 4, 4);
    expect(corner[2]).toBeGreaterThan(corner[0]); // blue-grey backdrop of the photo
  });

  test('projects saved before Phase 3 open with defaults and still export', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await page.getByTestId('save').click();
    await expect(page.getByText(/تم الحفظ|Saved on/).first()).toBeVisible();
    // Strip the Phase 3 fields, as an older version of the app would have stored the project.
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const r = indexedDB.open('radda');
          r.onsuccess = () => {
            const tx = r.result.transaction('projects', 'readwrite');
            const st = tx.objectStore('projects');
            const all = st.getAll();
            all.onsuccess = () => {
              for (const p of all.result) {
                for (const k of ['adjust', 'effects', 'background', 'crop', 'opacity']) delete p.edit[k];
                p.edit.captions = [{ id: 'old', text: 'قديم', x: 0.5, y: 0.2, size: 0.1, color: '#ffffff', strokeColor: '#000000', stroke: 0.2 }];
                st.put(p);
              }
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          };
        }),
    );
    await page.reload();
    await page.getByTestId('open-library').click();
    await page.getByTestId('library-open').first().click();
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    await page.getByTestId('tab-effects').click();
    await expect(page.getByTestId('preset-none')).toHaveAttribute('aria-checked', 'true');
    const png = await exportStill(page, 'old-project');
    expect(pngPixel(png, 256, 256)[3]).toBe(255);
  });
});
