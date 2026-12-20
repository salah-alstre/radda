import { test, expect } from '@playwright/test';
import { openApp, openExport, trackRequests, saveDownload } from './helpers';
import { probe, decodeAudio, peak } from './media';

test('editor opens directly with picker, example and library', async ({ page }, info) => {
  const net = trackRequests(page);
  await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('button', { name: 'اختر صورة أو فيديو أو GIF' })).toBeVisible();
  await expect(page.getByTestId('try-example')).toBeVisible();
  await page.screenshot({ path: `docs/screens/${info.project.name}-empty.png` });
  await page.getByTestId('try-example').click();
  const stage = page.getByTestId('stage-canvas');
  await expect(stage).toBeVisible();
  const primary = page.getByTestId('primary-export');
  await expect(primary).toBeVisible();
  await expect(primary).toHaveText(/جهّز لواتساب/);
  const vp = page.viewportSize()!;
  const pb = (await primary.boundingBox())!;
  expect(pb.y + pb.height).toBeLessThanOrEqual(vp.height);
  // Preview sits above the tool tray on phones.
  const sb = (await stage.boundingBox())!;
  const tb = (await page.getByTestId('tab-image').boundingBox())!;
  if (vp.width < 1024) expect(sb.y).toBeLessThan(tb.y);
  // Comfortable tap targets for the tray and primary action.
  expect(tb.height).toBeGreaterThanOrEqual(40);
  expect(pb.height).toBeGreaterThanOrEqual(44);
  // Timeline is left-to-right even in Arabic.
  await expect(page.getByTestId('timeline')).toHaveCSS('direction', 'ltr');
  await page.screenshot({ path: `docs/screens/${info.project.name}-editor.png` });
  for (const tab of ['audio', 'text', 'image'] as const) {
    await page.getByTestId(`tab-${tab}`).click();
    await expect(page.getByTestId(`tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
  }
  await page.getByTestId('tab-audio').click();
  await page.screenshot({ path: `docs/screens/${info.project.name}-audio.png`, fullPage: true });
  expect(net.external()).toEqual([]);
});

test('help dialogs explain the in-app steps', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('try-example').click();
  await page.getByTestId('help-how').click();
  await expect(page.getByTestId('guide-video')).toContainText('الصوت الأصلي');
  await expect(page.getByTestId('guide-video')).toContainText('زر المرفقات');
  await page.keyboard.press('Escape');
  await page.getByTestId('help-speaker').click();
  await expect(page.getByTestId('speaker-help')).toContainText('حدّث واتساب');
  await expect(page.getByTestId('speaker-help')).toContainText('لا يستطيع المتصفح');
});

test('English switches to LTR, timeline stays LTR', async ({ page }, info) => {
  await openApp(page);
  await page.getByTestId('open-settings').click();
  await page.getByTestId('lang-en').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await page.getByTestId('try-example').click();
  await expect(page.getByTestId('primary-export')).toHaveText(/Prepare for WhatsApp/);
  await expect(page.getByTestId('timeline')).toHaveCSS('direction', 'ltr');
  await page.screenshot({ path: `docs/screens/${info.project.name}-english.png` });
});

test('keyboard can reach and open the export sheet', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit skips buttons in Tab order by default (macOS setting)');
  await openApp(page);
  await page.getByTestId('try-example').click();
  await page.getByTestId('primary-export').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('export-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-sheet')).toBeHidden();
});

test('typing a caption with the on-screen keyboard keeps the field visible', async ({ page }, info) => {
  const vp = page.viewportSize()!;
  test.skip(vp.width >= 1024, 'phone layout only');
  await openApp(page);
  await page.getByTestId('try-example').click();
  await page.getByTestId('tab-text').click();
  const input = page.getByTestId('caption-input');
  await input.click();
  // Emulate the keyboard shrinking the visual viewport.
  await page.setViewportSize({ width: vp.width, height: Math.round(vp.height * 0.55) });
  await input.fill('ههههه');
  await expect(input).toBeInViewport();
  await expect(page.getByTestId('primary-export')).toBeHidden();
  await page.screenshot({ path: `docs/screens/${info.project.name}-keyboard.png` });
  await input.blur();
  await page.setViewportSize(vp);
  await expect(page.getByTestId('primary-export')).toBeVisible();
});

test('example exports in this browser', async ({ page }, info) => {
  await openApp(page);
  await page.getByTestId('try-example').click();
  await openExport(page);
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('export-done').or(page.getByTestId('export-error'))).toBeVisible({ timeout: 170_000 });
  await page.screenshot({ path: `docs/screens/${info.project.name}-done.png`, fullPage: true });
  await expect(page.getByTestId('export-done')).toBeVisible();
  const file = await saveDownload(page, 'download-mp4', info.project.name);
  const p = probe(file);
  expect(p.streams.find((s) => s.codec_type === 'video')!.codec_name).toBe('h264');
  expect(peak(decodeAudio(file))).toBeGreaterThan(0.1);
});

test('preview plays, pauses and the chat preview speaker replays', async ({ page }, info) => {
  await openApp(page);
  await page.getByTestId('try-example').click();
  await page.getByTestId('play-toggle').click();
  await page.waitForTimeout(1200);
  // Dispatch directly: actionability checks can lag behind a control that re-renders every frame.
  await page.getByTestId('play-toggle').dispatchEvent('click');
  const t = await page.locator('span.tabular').filter({ hasText: '/' }).first().innerText();
  const secs = parseFloat(t.split('/')[0].split(':')[1]);
  expect(secs).toBeGreaterThan(0.5);
  expect(secs).toBeLessThan(2.5);
  await page.getByTestId('open-chat-preview').click();
  await expect(page.getByTestId('chat-speaker')).toBeVisible();
  await page.getByTestId('chat-speaker').click();
  await page.screenshot({ path: `docs/screens/${info.project.name}-chat.png` });
});
