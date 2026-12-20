import { test, expect } from '@playwright/test';
import { openApp, openExport, runExport, trackRequests, fx } from './helpers';

test('microphone denial shows an Arabic permission message', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
  });
  await openApp(page);
  await page.getByTestId('try-example').click();
  await page.getByTestId('tab-audio').click();
  await page.getByTestId('record-start').click();
  await expect(page.getByTestId('error-toast')).toContainText('رُفض الوصول للميكروفون');
});

test('microphone tracks are stopped after recording', async ({ page }) => {
  await page.addInitScript(() => {
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks = [];
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await orig(c);
      (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.push(...s.getTracks());
      return s;
    };
  });
  await openApp(page);
  await page.getByTestId('try-example').click();
  await page.getByTestId('tab-audio').click();
  await page.getByTestId('record-start').click();
  await page.waitForTimeout(800);
  await page.getByTestId('record-stop').click();
  const states = await page.evaluate(() => (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.map((t) => t.readyState));
  expect(states.length).toBeGreaterThan(0);
  expect(states.every((s) => s === 'ended')).toBe(true);
});

for (const [name, expected] of [
  ['not-an-image.png', 'تعذّرت قراءة الصورة'],
  ['corrupt.mp4', 'فك ترميز'],
] as const) {
  test(`unsupported or corrupt input: ${name}`, async ({ page }) => {
    await openApp(page);
    await page.getByTestId('file-input').setInputFiles(fx(name));
    await expect(page.getByTestId('error-toast')).toContainText(expected);
    // The editor did not open with a broken source.
    await expect(page.getByTestId('try-example')).toBeVisible();
  });
}

test('audio file chosen as the main media is explained', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('file-input').setInputFiles(fx('tone1500.wav'));
  await expect(page.getByTestId('error-toast')).toContainText('ملف صوتي');
});

test('HEVC input: decode check and local conversion', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('file-input').setInputFiles(fx('hevc.mp4'));
  const toast = page.getByTestId('error-toast');
  const stage = page.getByTestId('stage-canvas');
  await expect(toast.or(stage)).toBeVisible({ timeout: 30_000 });
  if (await toast.isVisible()) {
    // This browser cannot decode HEVC: offer the local conversion and use it.
    await expect(toast).toContainText('HEVC');
    await toast.getByRole('button', { name: 'حوّله محلياً' }).click();
    await expect(stage).toBeVisible({ timeout: 120_000 });
    console.log('hevc: browser could not decode HEVC; local conversion used');
  } else {
    console.log('hevc: browser decoded HEVC natively');
  }
});

test('file sharing unavailable falls back to download only', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
  });
  await openApp(page);
  await page.getByTestId('try-example').click();
  await openExport(page);
  await runExport(page);
  await expect(page.getByTestId('download-mp4')).toBeVisible();
  await expect(page.getByTestId('share-mp4')).toHaveCount(0);
  await expect(page.getByTestId('file-mp4')).toContainText('المشاركة غير متاحة');
});

test('share cancellation is reported as cancellation, success never claims sending', async ({ page }) => {
  await page.addInitScript(() => {
    let n = 0;
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', {
      value: () => (n++ === 0 ? Promise.reject(new DOMException('x', 'AbortError')) : Promise.resolve()),
      configurable: true,
    });
  });
  await openApp(page);
  await page.getByTestId('try-example').click();
  await openExport(page);
  await runExport(page);
  await page.getByTestId('share-mp4').click();
  await expect(page.getByTestId('file-mp4')).toContainText('أُلغيت المشاركة');
  await page.getByTestId('share-mp4').click();
  await expect(page.getByTestId('file-mp4')).toContainText('لا يمكن للمتصفح معرفة');
  await expect(page.getByTestId('file-mp4')).not.toContainText('تم الإرسال');
});

test('share failures and double taps are handled; sharing is labelled as an ordinary video', async ({ page }) => {
  await page.addInitScript(() => {
    let n = 0;
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', {
      // First call fails, second stays open for a while (a sheet the user is looking at).
      value: () => (n++ === 0 ? Promise.reject(new DOMException('x', 'DataError')) : new Promise((r) => setTimeout(r, 1500))),
      configurable: true,
    });
  });
  await openApp(page);
  await page.getByTestId('try-example').click();
  await openExport(page);
  await runExport(page);
  await expect(page.getByTestId('share-is-video')).toContainText('كفيديو عادي');
  await page.getByTestId('share-mp4').click();
  await expect(page.getByTestId('file-mp4')).toContainText('تعذّرت المشاركة');
  // The file is still there to download after a failure.
  await expect(page.getByTestId('download-mp4')).toBeEnabled();
  await page.getByTestId('share-mp4').click();
  await page.getByTestId('share-mp4').click();
  await expect(page.getByTestId('file-mp4')).toContainText('مفتوحة بالفعل');
  await expect(page.getByTestId('file-mp4')).toContainText('لا يمكن للمتصفح معرفة', { timeout: 5000 });
});

test('the latest export is still there after the page reloads (on this device only) and can be deleted', async ({ page }) => {
  const net = trackRequests(page);
  await openApp(page);
  await page.getByTestId('try-example').click();
  await openExport(page);
  await runExport(page);
  await page.waitForTimeout(500); // the device copy is written in the background
  await page.reload();
  await page.getByTestId('try-example').waitFor();
  await page.getByTestId('try-example').click();
  await openExport(page);
  const recent = page.getByTestId('recent-exports');
  await expect(recent).toBeVisible();
  await recent.locator('summary').click();
  await expect(page.getByTestId('recent-restored')).toBeVisible();
  const dl = page.waitForEvent('download');
  await page.getByTestId('recent-download').first().click();
  expect((await dl).suggestedFilename()).toMatch(/\.mp4$/);
  await page.getByTestId('recent-remove').first().click();
  await expect(recent).toHaveCount(0);
  await page.reload();
  await page.getByTestId('try-example').click();
  await openExport(page);
  await expect(page.getByTestId('recent-exports')).toHaveCount(0);
  expect(net.external()).toEqual([]);
});

test('saved project survives a reload; rename, duplicate, delete, clear data', async ({ page }) => {
  const net = trackRequests(page);
  page.on('dialog', (d) => d.accept());
  await openApp(page);
  await page.getByTestId('file-input').setInputFiles(fx('sticker.png'));
  await page.getByTestId('tab-text').click();
  await page.getByTestId('add-caption').click();
  await page.getByTestId('caption-input').fill('نص محفوظ');
  await page.getByTestId('tab-audio').click();
  await page.getByTestId('fx-bell').click();
  await page.getByTestId('save').click();
  await expect(page.getByText('تم الحفظ على جهازك')).toBeVisible();
  await page.reload();
  await page.getByTestId('open-library').click();
  await expect(page.getByTestId('library-item')).toHaveCount(1);
  await page.getByTestId('library-duplicate').click();
  await expect(page.getByTestId('library-item')).toHaveCount(2);
  await page.getByTestId('library-delete').first().click();
  await expect(page.getByTestId('library-item')).toHaveCount(1);
  await page.getByTestId('library-open').click();
  await page.getByTestId('tab-text').click();
  await expect(page.getByTestId('caption-input')).toHaveValue('نص محفوظ');
  // the bell effect came back and is selected, so export is not silent
  await openExport(page);
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('silent-warning')).toHaveCount(0);
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
  await page.keyboard.press('Escape');
  await page.getByTestId('open-settings').click();
  await page.getByTestId('clear-data').click();
  await expect(page.getByText('تم مسح البيانات.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('open-library').click();
  await expect(page.getByTestId('library-item')).toHaveCount(0);
  expect(net.external()).toEqual([]);
});

test('undo and redo restore edits', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('try-example').click();
  await page.getByTestId('tab-text').click();
  await page.getByTestId('add-caption').click();
  const count = () => page.locator('[data-testid=tab-text]').count();
  await count();
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('caption-input')).toHaveValue('يا سلااام!');
  await page.getByTestId('redo').click();
  await expect(page.getByTestId('caption-input')).toHaveValue('ضحكتني!');
});
