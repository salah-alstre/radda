// The export dialog ("جهّز لواتساب") and the other dialogs that share Modal: the header stays in
// view, only the body scrolls, the dialog itself never scrolls, and short content keeps its
// natural height. Runs on the local community backend because the long publish form needs it.
//
// The original bug: an off-screen (sr-only) radio inside a category pill was positioned against the
// dialog, inflating its scroll area; focusing «حيوانات» scrolled the whole dialog, hiding the header
// and leaving a blank area below the form.
import { test, expect, type Page } from '@playwright/test';
import { join } from 'node:path';
import { OUT } from './helpers';

const FIXTURE = join('fixtures', 'transparency', 'portrait-white.mp4');

interface Metrics {
  vh: number;
  dlg: [number, number];
  dTop: number;
  dSH: number;
  dCH: number;
  head: [number, number];
  body: [number, number];
  bTop: number;
  bSH: number;
  bCH: number;
  scrollers: string[];
}

/** Let finite animations (the dialog's rise, colour transitions) settle before measuring. */
const settle = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));

async function metrics(page: Page, testid = 'export-dialog'): Promise<Metrics & { contentEnd: number }> {
  await settle(page);
  return page.evaluate((testid) => {
    const d = document.querySelector(`[data-testid="${testid}"]`) as HTMLDialogElement;
    const body = d.querySelector('[data-modal-body]') as HTMLElement;
    const head = d.querySelector('[data-modal-head]') as HTMLElement;
    const r = (e: Element): [number, number] => {
      const x = e.getBoundingClientRect();
      return [Math.round(x.top), Math.round(x.bottom)];
    };
    const scrollers = [d, ...d.querySelectorAll('*')].filter((e) => e.scrollTop > 0).map((e) => (e === body ? 'body' : e.tagName));
    const content = body.firstElementChild as HTMLElement;
    return { contentEnd: Math.round(content.getBoundingClientRect().bottom), vh: innerHeight, dlg: r(d), dTop: d.scrollTop, dSH: d.scrollHeight, dCH: d.clientHeight, head: r(head), body: r(body), bTop: Math.round(body.scrollTop), bSH: body.scrollHeight, bCH: body.clientHeight, scrollers };
  }, testid);
}

/** The layout rules that must hold at every step. */
function expectSound(m: Metrics, label: string) {
  expect(m.dTop, `${label}: the dialog itself never scrolls`).toBe(0);
  expect(m.dSH, `${label}: no hidden overflow in the dialog`).toBeLessThanOrEqual(m.dCH + 1);
  expect(m.head[0], `${label}: header in view`).toBeGreaterThanOrEqual(m.dlg[0]);
  expect(m.head[0], `${label}: header on screen`).toBeGreaterThanOrEqual(0);
  expect(m.dlg[1], `${label}: dialog within the viewport`).toBeLessThanOrEqual(m.vh + 1);
  expect(m.scrollers.filter((s) => s !== 'body'), `${label}: only the body scrolls`).toEqual([]);
  expect(m.body[1], `${label}: body ends with the dialog`).toBeLessThanOrEqual(m.dlg[1]);
}

async function setLanguage(page: Page, lang: 'ar' | 'en') {
  if (lang === 'ar') return;
  await page.getByTestId('open-settings').first().click();
  await page.getByTestId('lang-en').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
}

async function openExportAndPublishForm(page: Page) {
  await page.getByTestId('primary-export').click();
  await expect(page.getByTestId('export-sheet')).toBeVisible();
  await page.getByTestId('workflow-video').click();
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
  await page.getByTestId('visibility-public').check();
  await expect(page.getByTestId('publish-form')).toBeVisible();
}

/** The reported path: «عام», «حيوانات», the tags field, consent, then the bottom. */
async function walk(page: Page, tag: string, shoot: boolean) {
  expectSound(await metrics(page), `${tag} public`);
  const animals = page.getByTestId('publish-cat-animals').locator('xpath=..');
  await animals.scrollIntoViewIfNeeded();
  await animals.click();
  await expect(page.getByTestId('publish-cat-animals')).toBeChecked();
  const afterAnimals = await metrics(page);
  expectSound(afterAnimals, `${tag} after animals`);
  if (shoot) await page.screenshot({ path: join(OUT, `dialog-${tag}-after-animals.png`) });
  await page.getByTestId('publish-tags').focus();
  expectSound(await metrics(page), `${tag} tags focused`);
  await page.getByTestId('publish-consent').check();
  expectSound(await metrics(page), `${tag} consent`);
  await page.locator('[data-testid="export-dialog"] [data-modal-body]').evaluate((b) => (b.scrollTop = b.scrollHeight));
  await page.waitForTimeout(150);
  const bottom = await metrics(page);
  expectSound(bottom, `${tag} bottom`);
  expect(bottom.bTop + bottom.bCH, `${tag}: reached the end`).toBeGreaterThanOrEqual(bottom.bSH - 1);
  // Scrolled to the end, the content ends at the body's padding: no blank area below it.
  expect(bottom.body[1] - bottom.contentEnd, `${tag}: no blank area under the content`).toBeLessThanOrEqual(24);
  expect(bottom.body[1] - bottom.contentEnd).toBeGreaterThanOrEqual(0);
  if (shoot) await page.screenshot({ path: join(OUT, `dialog-${tag}-bottom.png`) });
  test.info().annotations.push({ type: tag, description: JSON.stringify({ afterAnimals, bottom }) });
}

const SIZES: [number, number][] = [
  [1366, 768],
  [1920, 1080],
  [1440, 1600], // tall desktop
  [390, 844],
  [360, 740],
];

for (const lang of ['ar', 'en'] as const) {
  test(`export dialog keeps its header and a single scroll area at every size (${lang}) @desktop`, async ({ page }) => {
    test.skip(test.info().project.name !== 'community-desktop');
    test.setTimeout(400_000);
    await page.goto('/studio/');
    await page.getByTestId('file-input').setInputFiles(FIXTURE);
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    await setLanguage(page, lang);
    let first = true;
    for (const [w, h] of SIZES) {
      await page.setViewportSize({ width: w, height: h });
      // First pass is a fresh export; the rest reuse the cached one.
      await openExportAndPublishForm(page);
      if (!first) await expect(page.getByTestId('export-reused')).toBeVisible();
      first = false;
      await walk(page, `${lang}-${w}x${h}`, true);
      // Escape closes and returns focus to the button that opened it.
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('export-sheet')).toBeHidden();
      await expect(page.getByTestId('primary-export').first()).toBeFocused();
    }
  });
}

test('125% zoom and keyboard: arrows move between categories, the dialog stays put @desktop', async ({ browser }) => {
  test.skip(test.info().project.name !== 'community-desktop');
  test.setTimeout(300_000);
  // Browser zoom at 125% on a 1366×768 screen = a 1093×614 CSS viewport at 1.25 device pixels.
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1093, height: 614 }, deviceScaleFactor: 1.25 });
  const page = await ctx.newPage();
  await page.goto('/studio/');
  await page.getByTestId('file-input').setInputFiles(FIXTURE);
  await expect(page.getByTestId('stage-canvas')).toBeVisible();
  await openExportAndPublishForm(page);
  await walk(page, 'zoom125-1093x614', true);
  // Native radios: focus one, arrows change the checked category.
  await page.getByTestId('publish-cat-funny').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('publish-cat-funny')).toBeChecked();
  await page.keyboard.press('ArrowLeft');
  const checked = await page.locator('[data-testid^="publish-cat-"]:checked').getAttribute('data-testid');
  expect(checked).not.toBe('publish-cat-funny');
  expectSound(await metrics(page), 'after arrow');
  // The focus ring is drawn on the pill (has :focus-visible).
  const outline = await page.locator(`[data-testid="${checked}"]`).locator('xpath=..').evaluate((l) => getComputedStyle(l).outlineStyle);
  expect(outline).not.toBe('none');
  await ctx.close();
});

test('the body scroll resets on a new step only, and short dialogs keep their natural height @desktop', async ({ page }) => {
  test.skip(test.info().project.name !== 'community-desktop');
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/studio/');
  await page.getByTestId('file-input').setInputFiles(FIXTURE);
  await expect(page.getByTestId('stage-canvas')).toBeVisible();
  await page.getByTestId('primary-export').click();
  const body = page.locator('[data-testid="export-dialog"] [data-modal-body]');
  // Within a step: choosing another card keeps the scroll position.
  await body.evaluate((b) => (b.scrollTop = 200));
  await page.getByTestId('workflow-png').click();
  expect(await body.evaluate((b) => b.scrollTop)).toBeGreaterThan(150);
  // A new step (the result) starts at the top.
  await page.getByTestId('workflow-video').click();
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
  expect(await body.evaluate((b) => b.scrollTop)).toBe(0);
  await page.keyboard.press('Escape');

  // Other dialogs on the same Modal: natural height when short, the same rules when long.
  for (const [opener, name] of [
    ['help-how', 'how'],
    ['open-settings', 'settings'],
    ['open-library', 'library'],
    ['open-templates', 'templates'],
  ] as const) {
    const btn = page.getByTestId(opener).first();
    if (!(await btn.isVisible())) continue;
    await btn.click();
    const d = page.locator('dialog[open]');
    await expect(d).toBeVisible();
    await settle(page);
    const m = await page.evaluate(() => {
      const d = document.querySelector('dialog[open]') as HTMLDialogElement;
      const b = d.querySelector('[data-modal-body]') as HTMLElement;
      const h = d.querySelector('[data-modal-head]') as HTMLElement;
      return { dTop: d.scrollTop, dSH: d.scrollHeight, dCH: d.clientHeight, bSH: b.scrollHeight, bCH: b.clientHeight, head: h.getBoundingClientRect().top, dlg: d.getBoundingClientRect().height, vh: innerHeight };
    });
    expect(m.dTop, name).toBe(0);
    expect(m.dSH, name).toBeLessThanOrEqual(m.dCH + 1);
    expect(m.head, name).toBeGreaterThanOrEqual(0);
    // Short content: no forced height (the dialog is as tall as its content).
    if (m.bSH <= m.bCH) expect(m.dlg, `${name} natural height`).toBeLessThan(m.vh * 0.92 - 2);
    await settle(page);
    await page.screenshot({ path: join(OUT, `dialog-other-${name}.png`) });
    await page.keyboard.press('Escape');
    await expect(d).toBeHidden();
  }
});

test('phone: the export dialog layout holds through the publish form @mobile', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit' && process.platform === 'win32', 'no video decoding in Playwright WebKit on Windows (an export is needed first)');
  test.setTimeout(300_000);
  await page.goto('/studio/');
  await page.getByTestId('file-input').setInputFiles(FIXTURE);
  await expect(page.getByTestId('stage-canvas')).toBeVisible();
  await openExportAndPublishForm(page);
  await walk(page, `${test.info().project.name}`, true);
});
