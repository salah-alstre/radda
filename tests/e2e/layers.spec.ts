import { test, expect, type Page } from '@playwright/test';
import { openApp, openExport, saveDownload, loadFile } from './helpers';
import { pngPixel, pngRaw } from './media';

// Text layer transforms: select, drag, resize, rotate, snap, keyboard, lock/hide, mouse and touch,
// RTL and LTR — and the export must match the preview pixel for pixel.

const OUT = 512;

async function setup(page: Page, lang: 'ar' | 'en' = 'ar') {
  await page.addInitScript((l) => localStorage.setItem('radda.lang', l), lang);
  await openApp(page);
  await loadFile(page, 'sticker.png');
  await page.getByTestId('tab-text').click();
  await page.getByTestId('add-caption').click();
}

async function canvasRect(page: Page) {
  const r = await page.getByTestId('stage-canvas').boundingBox();
  if (!r) throw new Error('no canvas');
  return r;
}
/** Output-pixel point → page coordinates. */
async function at(page: Page, x: number, y: number) {
  const r = await canvasRect(page);
  return { x: r.x + (x / OUT) * r.width, y: r.y + (y / OUT) * r.height };
}
/** Centre of the selection box in output pixels. */
async function selCentre(page: Page) {
  const b = await page.getByTestId('selection-box').boundingBox();
  const r = await canvasRect(page);
  if (!b) throw new Error('nothing selected');
  return { x: ((b.x + b.width / 2 - r.x) / r.width) * OUT, y: ((b.y + b.height / 2 - r.y) / r.height) * OUT, w: (b.width / r.width) * OUT };
}
async function mouseDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, hold?: () => Promise<void>) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
  await hold?.();
  await page.mouse.up();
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
async function exportPng(page: Page, prefix: string) {
  await page.keyboard.press('Escape'); // deselect (selection UI is never drawn into the canvas anyway)
  await openExport(page);
  await page.getByTestId('workflow-still').click();
  await page.getByTestId('export-run').click();
  const anyway = page.getByTestId('export-anyway');
  const done = page.getByTestId('export-done');
  await expect(anyway.or(done)).toBeVisible({ timeout: 60_000 });
  if (await anyway.isVisible()) await anyway.click();
  await expect(done).toBeVisible({ timeout: 120_000 });
  return saveDownload(page, 'download-png', prefix);
}
function compare(a: Buffer, b: Buffer) {
  let sum = 0;
  let max = 0;
  let big = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    sum += d;
    if (d > max) max = d;
    if (d > 16) big++;
  }
  return { mean: sum / a.length, max, bigRatio: big / a.length };
}

for (const lang of ['ar', 'en'] as const) {
  test(`mouse: select, drag, resize and rotate text (${lang}); export matches preview`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'mouse test');
    await setup(page, lang);
    // New caption is centred at (256, 440).
    await mouseDrag(page, await at(page, 256, 440), await at(page, 150, 120));
    let c = await selCentre(page);
    expect(Math.abs(c.x - 150)).toBeLessThan(3);
    expect(Math.abs(c.y - 120)).toBeLessThan(3);

    // Resize from the bottom-right corner: the box grows.
    const w0 = c.w;
    const se = await page.getByTestId('handle-se').boundingBox();
    // Pull the corner outwards along the diagonal by half its distance from the centre: ×1.5.
    const hx = se!.x + se!.width / 2;
    const hy = se!.y + se!.height / 2;
    const ctr = await at(page, c.x, c.y);
    await mouseDrag(page, { x: hx, y: hy }, { x: hx + (hx - ctr.x) * 0.5, y: hy + (hy - ctr.y) * 0.5 });
    c = await selCentre(page);
    expect(c.w / w0).toBeGreaterThan(1.35);
    expect(c.w / w0).toBeLessThan(1.65);
    expect(Math.abs(c.x - 150)).toBeLessThan(3); // resizing keeps the centre

    // Rotate with the top handle: dragging it to the right of the centre gives 90° (snapped).
    const rh = await page.getByTestId('handle-rotate').boundingBox();
    const centre = await at(page, c.x, c.y);
    await mouseDrag(page, { x: rh!.x + rh!.width / 2, y: rh!.y + rh!.height / 2 }, { x: centre.x + 120, y: centre.y + 1 });
    await expect(page.getByTestId('selection-box')).toHaveAttribute('data-rot', '90');

    // Preview and export are drawn by the same code: compare every pixel.
    await page.keyboard.press('Escape');
    const preview = await stageRgba(page);
    const png = await exportPng(page, `layers-${lang}`);
    const diff = compare(preview, pngRaw(png));
    console.log(lang, 'preview vs export', JSON.stringify(diff));
    expect(diff.mean).toBeLessThan(0.5);
    expect(diff.bigRatio).toBeLessThan(0.002);
  });
}

test('snapping guide appears near the centre; Alt disables snapping', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse test');
  await setup(page);
  await mouseDrag(page, await at(page, 256, 440), await at(page, 251, 300), async () => {
    await expect(page.getByTestId('guide-v')).toBeVisible();
  });
  expect(Math.abs((await selCentre(page)).x - 256)).toBeLessThan(1.5);
  await expect(page.getByTestId('guide-v')).toHaveCount(0);
  await page.keyboard.down('Alt');
  await mouseDrag(page, await at(page, 256, 300), await at(page, 251, 200));
  await page.keyboard.up('Alt');
  expect(Math.abs((await selCentre(page)).x - 251)).toBeLessThan(1.5);
});

test('keyboard: arrows nudge 1 px, Shift 10 px; Ctrl+D duplicates; Delete removes; undo restores', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard test');
  await setup(page);
  const p = await at(page, 256, 440);
  await page.mouse.click(p.x, p.y);
  const c0 = await selCentre(page);
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowUp');
  await expect.poll(async () => Math.round((await selCentre(page)).x - c0.x)).toBe(5);
  await expect.poll(async () => Math.round(c0.y - (await selCentre(page)).y)).toBe(10);
  await page.keyboard.press('Control+d');
  await expect(page.getByTestId('layer-row')).toHaveCount(2);
  await page.getByTestId('stage-canvas').focus();
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('layer-row')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('layer-row')).toHaveCount(2);
});

test('double-click opens the text for editing; lock prevents moving; hidden layers are not exported', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse test');
  await setup(page);
  const p = await at(page, 256, 440);
  await page.mouse.dblclick(p.x, p.y);
  await expect(page.getByTestId('caption-input')).toBeFocused();

  await page.getByTestId('layer-lock').click();
  await mouseDrag(page, await at(page, 256, 440), await at(page, 100, 100));
  await page.mouse.click(p.x, p.y);
  const c = await selCentre(page);
  expect(Math.abs(c.y - 440)).toBeLessThan(3);
  await expect(page.getByTestId('handle-se')).toHaveCount(0);

  // Hidden: the white text pixels at its centre disappear from the export.
  const visible = pngPixel(await exportPng(page, 'visible'), 256, 440);
  await page.keyboard.press('Escape');
  await page.getByTestId('tab-text').click();
  await page.getByTestId('layer-hide').click();
  const hidden = pngPixel(await exportPng(page, 'hidden'), 256, 440);
  console.log('visible', visible, 'hidden', hidden);
  expect(hidden[3]).toBe(0);
});

test('the eraser of the Background tool never captures drags meant for text', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse test');
  await setup(page);
  await page.getByTestId('tab-background').click();
  await page.getByTestId('tool-erase').click();
  await page.getByTestId('tab-text').click();
  // Drag across the opaque sticker body: must move the text, not erase the photo.
  await mouseDrag(page, await at(page, 256, 440), await at(page, 256, 230));
  expect(Math.abs((await selCentre(page)).y - 230)).toBeLessThan(3);
  await page.keyboard.press('Escape');
  const png = await exportPng(page, 'no-erase');
  expect(pngPixel(png, 200, 330)[3]).toBe(255);
});

test('touch: drag small text with a finger, pinch to scale and rotate it', async ({ page, isMobile, browserName }) => {
  test.skip(!isMobile || browserName !== 'chromium', 'needs real touch events (Chromium CDP)');
  await setup(page);
  // Make the text tiny: still grabbable thanks to the 44 px finger target. The text box keeps
  // focus (keyboard up), as when a user types and then drags.
  await page.getByTestId('caption-input').fill('ها');
  await page.getByLabel(/الحجم/).first().focus();
  await page.keyboard.press('Home');
  await page.getByTestId('caption-input').focus();
  // Wait for the typing layout (smaller stage) to finish its transition.
  let last = '';
  await expect
    .poll(async () => {
      const b = JSON.stringify(await page.getByTestId('stage-canvas').boundingBox());
      const stable = b === last;
      last = b;
      return stable;
    }, { intervals: [150] })
    .toBe(true);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) });

  // Start the finger 12 CSS px off the tiny text.
  const a = await at(page, 256, 440);
  const start = { x: a.x + 12, y: a.y };
  const end = await at(page, 300, 200);
  await touch('touchStart', [start]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: start.x + ((end.x - start.x) * i) / 8, y: start.y + ((end.y - start.y) * i) / 8 }]);
  await touch('touchEnd', []);
  await expect.poll(async () => Math.round((await selCentre(page)).y)).toBeGreaterThan(196);
  const c = await selCentre(page);
  expect(Math.abs(c.y - 200)).toBeLessThan(4);

  // Pinch: finger 1 on the text, finger 2 below; spread and turn by 90°.
  const p1 = await at(page, c.x, c.y);
  const p2 = { x: p1.x, y: p1.y + 30 };
  await touch('touchStart', [p1]);
  await touch('touchStart', [p1, p2]);
  for (let i = 1; i <= 8; i++) {
    const k = i / 8;
    const ang = Math.PI / 2 + (Math.PI / 2) * k; // from pointing down to pointing left
    const r = 30 + 40 * k;
    await touch('touchMove', [p1, { x: p1.x + Math.cos(ang) * r, y: p1.y + Math.sin(ang) * r }]);
  }
  await touch('touchEnd', []);
  await expect(page.getByTestId('selection-box')).toHaveAttribute('data-rot', '90');
  const after = await selCentre(page);
  expect(after.w).toBeGreaterThan(c.w * 1.8); // spread from 30 to 70 px

});
