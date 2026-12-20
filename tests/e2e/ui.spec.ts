import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { openApp, loadFile, openExport, saveDownload } from './helpers';
import { pngPixel } from './media';

// Phase 2 layout: themes, tool rail, layers panel, canvas view zoom, preview backdrop,
// timeline zoom/ruler, phone layout, accessible names, and screenshots for review.

const SHOTS = 'docs/screens';
mkdirSync(SHOTS, { recursive: true });

async function canvasBox(page: Page) {
  const b = await page.getByTestId('stage-canvas').boundingBox();
  if (!b) throw new Error('no canvas');
  return b;
}
async function unnamedButtons(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('button,[role=tab],[role=radio],[role=menuitem]')]
      .filter((b) => (b as HTMLElement).offsetParent !== null)
      .filter((b) => !(b.textContent ?? '').trim() && !b.getAttribute('aria-label') && !b.getAttribute('title') && !(b as HTMLButtonElement).labels?.length)
      .map((b) => b.outerHTML.slice(0, 120)),
  );
}

test('theme: dark by default, light persists across reloads before first paint', async ({ page }) => {
  await openApp(page);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  const bgDark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.getByTestId('theme-toggle').click();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  const bgLight = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bgLight).not.toBe(bgDark);
  // The saved theme is applied by the inline script, before the app's own code runs.
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => ((window as unknown as { __themeAtDcl: string }).__themeAtDcl = document.documentElement.dataset.theme ?? ''));
  });
  await page.reload();
  expect(await page.evaluate(() => (window as unknown as { __themeAtDcl: string }).__themeAtDcl)).toBe('light');
});

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop layout');

  test('tool rail, layers panel and accessible names', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('try-example').click();
    for (const id of ['image', 'text', 'audio', 'layers']) {
      await page.getByTestId(`tab-${id}`).click();
      await expect(page.getByTestId(`tab-${id}`)).toHaveAttribute('aria-selected', 'true');
      expect(await unnamedButtons(page), `unnamed controls in ${id}`).toEqual([]);
    }
    await expect(page.getByTestId('layers-panel')).toBeVisible();
    await expect(page.getByTestId('layer-base')).toBeVisible();
    await page.getByTestId('layer-row').first().getByRole('button').first().click();
    await expect(page.getByTestId('selection-box')).toBeVisible();
    // Selecting on the canvas from the Layers tool keeps the Layers panel open.
    await expect(page.getByTestId('tab-layers')).toHaveAttribute('aria-selected', 'true');
  });

  test('view zoom scales only the preview; text still drags to the right spot; export unchanged', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await page.getByTestId('tab-text').click();
    await page.getByTestId('add-caption').click();
    const fit = await canvasBox(page);
    await page.getByTestId('zoom-in').click();
    await page.getByTestId('zoom-in').click();
    await expect(page.getByTestId('zoom-label')).toHaveText('150%');
    const big = await canvasBox(page);
    expect(big.width / fit.width).toBeGreaterThan(1.45);
    expect(big.width / fit.width).toBeLessThan(1.55);

    // Drag the caption at 150% zoom: scroll it into view first, then move it 60 output px up.
    await page.getByTestId('selection-box').scrollIntoViewIfNeeded();
    const sel = (await page.getByTestId('selection-box').boundingBox())!;
    const c = await canvasBox(page);
    const from = { x: sel.x + sel.width / 2, y: sel.y + sel.height / 2 };
    const dy = (60 / 512) * c.height;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(from.x, from.y - (dy * i) / 6);
    await page.mouse.up();
    await page.getByTestId('zoom-fit').click();
    await expect(page.getByTestId('zoom-label')).toHaveText('100%');
    const after = (await page.getByTestId('selection-box').boundingBox())!;
    const c2 = await canvasBox(page);
    const cy = ((after.y + after.height / 2 - c2.y) / c2.height) * 512;
    expect(Math.abs(cy - (440 - 60))).toBeLessThan(3);

    // Preview backdrop is preview-only: a light backdrop never reaches the exported PNG.
    await page.getByTestId('backdrop-light').click();
    await expect(page.locator('[data-backdrop="light"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await openExport(page);
    await page.getByTestId('workflow-still').click();
    await page.getByTestId('export-run').click();
    const anyway = page.getByTestId('export-anyway');
    const done = page.getByTestId('export-done');
    await expect(anyway.or(done)).toBeVisible({ timeout: 60_000 });
    if (await anyway.isVisible()) await anyway.click();
    await expect(done).toBeVisible({ timeout: 60_000 });
    const png = await saveDownload(page, 'download-png', 'ui-backdrop');
    expect(pngPixel(png, 2, 2)[3]).toBe(0);
    // The choice is remembered.
    await page.reload();
    await page.getByTestId('try-example').click();
    await expect(page.locator('[data-backdrop="light"]')).toBeVisible();
  });

  test('timeline zoom widens the track, shows a ruler, and trimming still maps to seconds', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('try-example').click();
    const track = page.getByTestId('timeline-track');
    const w1 = (await track.boundingBox())!.width;
    const ticks1 = await page.getByTestId('ruler').locator('span.tabular').count();
    await page.getByTestId('tl-zoom-in').click();
    await page.getByTestId('tl-zoom-in').click();
    await expect(page.getByTestId('tl-zoom')).toHaveText('2×');
    const w2 = (await track.boundingBox())!.width;
    expect(w2 / w1).toBeGreaterThan(1.8);
    expect(await page.getByTestId('ruler').locator('span.tabular').count()).toBeGreaterThanOrEqual(ticks1);
    // Drag the end handle onto the "2s" tick of the zoomed ruler.
    const tick = page.getByTestId('ruler').getByText('2s', { exact: true });
    const end = page.getByTestId('trim-end');
    await end.scrollIntoViewIfNeeded();
    const eb = (await end.boundingBox())!;
    const kb = (await tick.boundingBox())!;
    await page.mouse.move(eb.x + 2, eb.y + eb.height / 2);
    await page.mouse.down();
    await page.mouse.move(kb.x + kb.width / 2, eb.y + eb.height / 2, { steps: 6 });
    await page.mouse.up();
    const v = parseFloat(await page.getByTestId('field-end').inputValue());
    expect(Math.abs(v - 2)).toBeLessThan(0.08);
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`screenshot desktop ${theme}`, async ({ page, browserName }) => {
      await page.addInitScript((th) => localStorage.setItem('radda.theme', th), theme);
      await page.setViewportSize({ width: 1440, height: 900 });
      await openApp(page);
      await page.getByTestId('try-example').click();
      await page.getByTestId('tab-text').click();
      await page.getByTestId('stage-canvas').click({ position: { x: 200, y: 60 } });
      await page.screenshot({ path: `${SHOTS}/desktop-${theme}-${browserName}.png` });
    });
  }
});

test.describe('phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone layout');

  test('menu, collapsible panel, persistent export, no sideways scroll', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('try-example').click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.getByTestId('primary-export')).toBeVisible();
    expect(await unnamedButtons(page)).toEqual([]);

    const small = await canvasBox(page);
    await page.getByTestId('panel-toggle').click();
    await expect(page.getByRole('tabpanel')).toHaveCount(0);
    await expect.poll(async () => (await canvasBox(page)).width).toBeGreaterThan(small.width * 1.1);
    await expect(page.getByTestId('primary-export')).toBeVisible();
    await page.getByTestId('tab-audio').click();
    await expect(page.getByRole('tabpanel')).toBeVisible();

    await page.getByTestId('more-menu').click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.getByTestId('theme-toggle').click();
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
    await page.getByTestId('more-menu').click();
    await page.getByTestId('open-library').click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`screenshot phone ${theme}`, async ({ page, browserName }) => {
      await page.addInitScript((th) => localStorage.setItem('radda.theme', th), theme);
      await openApp(page);
      await page.getByTestId('try-example').click();
      await page.screenshot({ path: `${SHOTS}/phone-${theme}-${browserName}.png` });
    });
  }
});
