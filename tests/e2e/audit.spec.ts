import { test, expect } from '@playwright/test';
import { openApp, loadFile, openExport } from './helpers';

// Phase 8 audit checks: mobile keyboard zoom, crash recovery, worker processing, object URLs.

test('no text field is smaller than 16 px (iOS would zoom the page on focus)', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layouts');
  await openApp(page);
  await loadFile(page, 'sticker.png');
  const tabs = ['tab-image', 'tab-background', 'tab-effects', 'tab-text', 'tab-elements', 'tab-audio', 'tab-layers'];
  const small = new Set<string>();
  for (const tab of tabs) {
    await page.getByTestId(tab).click();
    await page.waitForTimeout(200);
    // Open every collapsible section so its fields are checked too.
    for (const s of await page.locator('details:not([open]) > summary').all()) await s.click().catch(() => undefined);
    const found = await page.evaluate(() =>
      [...document.querySelectorAll('input, textarea, select')]
        .filter((el) => {
          const i = el as HTMLInputElement;
          if (['range', 'color', 'checkbox', 'radio', 'file', 'hidden'].includes(i.type)) return false;
          const r = i.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && parseFloat(getComputedStyle(i).fontSize) < 16;
        })
        .map((el) => `${el.tagName}[${(el as HTMLElement).dataset.testid ?? (el as HTMLInputElement).name ?? ''}] ${getComputedStyle(el).fontSize}`),
    );
    found.forEach((f) => small.add(`${tab}: ${f}`));
  }
  expect([...small]).toEqual([]);
});

test.describe('desktop audit', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop');

  test('an unexpected error shows a recovery screen, and the draft brings the work back', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await page.getByRole('textbox', { name: /اسم المشروع|Project name/ }).fill('قبل الانهيار');
    await page.waitForTimeout(2000); // the draft is written 1.2 s after the last change
    // Simulate a rendering bug: every canvas draw now throws.
    await page.evaluate(() => {
      const boom = () => {
        throw new Error('simulated drawing failure');
      };
      CanvasRenderingContext2D.prototype.drawImage = boom;
      if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') OffscreenCanvasRenderingContext2D.prototype.drawImage = boom;
    });
    await page.getByTestId('tab-image').click();
    await page.getByRole('slider').first().press('ArrowLeft');
    await expect(page.getByTestId('crash-screen')).toBeVisible();
    await expect(page.getByTestId('crash-screen')).toContainText(/حدث خطأ|Something went wrong/);
    await page.getByTestId('crash-reload').click();
    await expect(page.getByTestId('draft-banner')).toBeVisible();
    await expect(page.getByTestId('draft-banner')).toContainText('قبل الانهيار');
    await page.getByTestId('draft-restore').click();
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
  });

  test('pitch/voice processing runs in the DSP worker', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('audio-file-input').setInputFiles('fixtures/tone1500.wav');
    await expect(page.getByTestId('busy')).toHaveCount(0);
    await page.getByTestId('sec-voice').locator('summary').click();
    await page.getByTestId('voice-robot').click();
    await expect
      .poll(() => page.evaluate(() => performance.getEntriesByType('resource').some((e) => /dsp\.worker/.test(e.name))), { timeout: 10_000 })
      .toBe(true);
  });

  test('the export preview releases its object URL when the sheet closes', async ({ page }) => {
    await page.addInitScript(() => {
      // Media URLs only: the encoder's own script/WASM URLs are a deliberate, bounded cache.
      const live = new Map<string, string>();
      const c = URL.createObjectURL.bind(URL);
      const r = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = (o: Blob | MediaSource) => {
        const u = c(o);
        live.set(u, o instanceof Blob ? o.type : 'mediasource');
        return u;
      };
      URL.revokeObjectURL = (u: string) => {
        live.delete(u);
        r(u);
      };
      (window as unknown as { liveUrls: () => string[] }).liveUrls = () => [...live.values()].filter((t) => /^(image|video|audio)\//.test(t) || t === '');
    });
    await openApp(page);
    await loadFile(page, 'sticker.png');
    const count = () => page.evaluate(() => (window as unknown as { liveUrls: () => string[] }).liveUrls());
    const before = await count();
    for (let i = 0; i < 3; i++) {
      await openExport(page);
      await page.getByTestId('workflow-png').click();
      await page.getByTestId('export-run').click();
      await expect(page.getByTestId('final-preview')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('export-sheet')).toBeHidden();
    }
    await page.waitForTimeout(300);
    expect(await count()).toEqual(before);
  });
});
