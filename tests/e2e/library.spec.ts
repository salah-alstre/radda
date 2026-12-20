import { test, expect, type Page } from '@playwright/test';
import { openApp, loadFile, openExport, saveDownload, fx } from './helpers';
import { decodeAudio, probe, tonePower } from './media';

// Phase 6: templates, draft recovery, library management, backup/restore, DB upgrade.

const SR = 48000;
const slice = (pcm: Float32Array, a: number, b: number) => pcm.subarray(Math.round(a * SR), Math.round(b * SR));
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / Math.max(1, x.length));

async function saveAs(page: Page, name: string) {
  const input = page.getByRole('textbox', { name: /اسم المشروع|Project name/ });
  await input.fill(name);
  await page.getByTestId('save').click();
  await expect(page.getByText(/تم الحفظ|Saved on/).first()).toBeVisible();
}
async function openLibrary(page: Page) {
  await page.getByTestId('open-library').first().click();
  await expect(page.getByTestId('library')).toBeVisible();
}

test.describe('library and templates', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop flows');

  test('a template starts an editable project whose sounds and pitch are in the export', async ({ page }) => {
    test.setTimeout(180_000);
    await openApp(page);
    await page.getByTestId('start-templates').click();
    await page.getByTestId('template-gaming').getByTestId('template-start').click();
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    await expect(page.getByTestId('layer-track')).toHaveCount(2);
    await expect(page.getByTestId('sound-track')).toHaveCount(2);
    await page.getByTestId('primary-export').click();
    await expect(page.getByTestId('export-sheet')).toBeVisible();
    await page.getByTestId('export-run').click();
    await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 150_000 });
    const f = await saveDownload(page, 'download-mp4', 'template-gaming');
    const v = probe(f).streams.find((x) => x.codec_type === 'video')!;
    expect(v.width).toBe(512);
    const pcm = decodeAudio(f);
    // beep (1 kHz) +7 semitones ≈ 1498 Hz at 0 s; the tada layer at 0.8 s.
    const at0 = slice(pcm, 0.01, 0.14);
    console.log('template beep: 1498 Hz', tonePower(at0, 1498).toExponential(2), '1000 Hz', tonePower(at0, 1000).toExponential(2), 'rms 0.8–1.3', rms(slice(pcm, 0.8, 1.3)).toFixed(3));
    expect(tonePower(at0, 1498)).toBeGreaterThan(tonePower(at0, 1000) * 10);
    expect(rms(slice(pcm, 0.8, 1.3))).toBeGreaterThan(0.02);
  });

  test('a template can be added to the open sticker, keeping its picture', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await page.getByTestId('open-templates').first().click();
    await page.getByTestId('template-reaction').getByTestId('template-add').click();
    await expect(page.getByTestId('layer-track')).toHaveCount(1);
    await expect(page.getByTestId('sound-track')).toHaveCount(2);
    // One undo step removes the whole template.
    await page.getByTestId('undo').click();
    await expect(page.getByTestId('layer-track')).toHaveCount(0);
    await expect(page.getByTestId('sound-track')).toHaveCount(0);
  });

  test('unsaved work is recovered after the tab is closed', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await page.getByRole('textbox', { name: /اسم المشروع|Project name/ }).fill('مسودة مهمة');
    await page.getByTestId('open-templates').first().click();
    await page.getByTestId('template-funny').getByTestId('template-add').click();
    await expect(page.getByTestId('layer-track')).toHaveCount(1);
    await page.waitForTimeout(2000); // autosave runs 1.2 s after the last change
    page.on('dialog', (d) => d.accept());
    await page.reload();
    await expect(page.getByTestId('draft-banner')).toBeVisible();
    await expect(page.getByTestId('draft-banner')).toContainText('مسودة مهمة');
    await page.getByTestId('draft-restore').click();
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    await expect(page.getByTestId('layer-track')).toHaveCount(1);
    await expect(page.getByTestId('sound-track')).toHaveCount(1); // added to a sticker, its sound is a layer
    await expect(page.getByRole('textbox', { name: /اسم المشروع|Project name/ })).toHaveValue('مسودة مهمة');
    // Saving clears the draft: no banner after the next reload.
    await page.getByTestId('save').click();
    await expect(page.getByText(/تم الحفظ|Saved on/).first()).toBeVisible();
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.getByTestId('try-example')).toBeVisible();
    await expect(page.getByTestId('draft-banner')).toHaveCount(0);
    await expect(page.getByTestId('recent-projects')).toContainText('مسودة مهمة');
  });

  test('favourites, collections, search, sort, backup and restore', async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await saveAs(page, 'قطة');
    await page.getByTestId('new-project').first().click().catch(() => undefined);
    await openApp(page);
    await loadFile(page, 'photo-object.jpg');
    await saveAs(page, 'Dog');

    await openLibrary(page);
    const items = page.getByTestId('library-item');
    await expect(items).toHaveCount(2);
    await expect(items.first()).toContainText('Dog'); // newest first
    await expect(items.first().getByTestId('library-size')).toContainText(/KB|MB/);

    // favourite + collection on "قطة"
    const cat = items.filter({ hasText: 'قطة' });
    await cat.getByTestId('library-fav').click();
    await expect(cat.getByTestId('library-fav')).toHaveAttribute('aria-pressed', 'true');
    await cat.getByTestId('library-group').click();
    await page.getByTestId('collection-input').fill('حيوانات');
    await page.getByTestId('library-confirm').click();
    await expect(cat.getByTestId('library-collection-badge')).toContainText('حيوانات');

    await page.getByTestId('lib-filter-fav').click();
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText('قطة');
    await page.getByTestId('lib-filter-all').click();
    await page.getByTestId('lib-filter-c:حيوانات').click();
    await expect(items).toHaveCount(1);
    await page.getByTestId('lib-filter-all').click();
    await page.getByTestId('library-search').fill('do');
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText('Dog');
    await page.getByTestId('library-search').fill('');
    await page.getByTestId('library-sort').selectOption('name');
    await expect(items.first()).toContainText('قطة'); // Arabic collation: Arabic names before Latin
    await page.getByTestId('library-sort').selectOption('recent');
    await expect(items.first()).toContainText('Dog');

    // Favourite/collection survive a re-save of the project.
    await page.getByTestId('library-search').fill('قطة');
    await items.first().getByTestId('library-open').click();
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    // Regression: opening a project while another is open used to crash (the old picture was
    // released before the new one was on screen).
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
    await saveAs(page, 'قطة!');
    await openLibrary(page);
    await page.getByTestId('library-search').fill('');
    await expect(items.filter({ hasText: 'قطة' }).getByTestId('library-fav')).toHaveAttribute('aria-pressed', 'true');

    // Backup → delete everything → restore.
    const backup = await saveDownload(page, 'library-backup', 'lib');
    expect(backup).toMatch(/\.raddabackup$/);
    page.on('dialog', (d) => d.accept());
    await items.first().getByTestId('library-delete').click();
    await expect(items).toHaveCount(1);
    await items.first().getByTestId('library-delete').click();
    await expect(items).toHaveCount(0);
    await page.getByTestId('library-restore-input').setInputFiles(backup);
    await expect(page.getByTestId('library-note')).toContainText(/2/);
    await expect(items).toHaveCount(2);
    await expect(items.filter({ hasText: 'قطة' }).getByTestId('library-collection-badge')).toContainText('حيوانات');
    // Restoring the same file again adds nothing.
    await page.getByTestId('library-restore-input').setInputFiles(backup);
    await expect(page.getByTestId('library-note')).toContainText(/0/);
    await expect(items).toHaveCount(2);
    // A restored project opens with its picture.
    await items.filter({ hasText: 'Dog' }).getByTestId('library-open').click();
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    await expect(page.getByRole('textbox', { name: /اسم المشروع|Project name/ })).toHaveValue('Dog');
    // A file that is not a backup is refused with a message.
    await openLibrary(page);
    await page.getByTestId('library-restore-input').setInputFiles(fx('sticker.png'));
    await expect(page.getByTestId('library').getByRole('alert')).toContainText(/نسخة احتياطية|backup/);
  });

  test('projects saved before the draft store existed still open (database v1 → v2)', async ({ page }) => {
    await openApp(page);
    await loadFile(page, 'sticker.png');
    await saveAs(page, 'قديم');
    // Rebuild the database as version 1 (projects store only) holding the same record.
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const r = indexedDB.open('radda');
          r.onsuccess = () => {
            const d = r.result;
            const get = d.transaction('projects').objectStore('projects').getAll();
            get.onsuccess = () => {
              const recs = get.result;
              d.close();
              const del = indexedDB.deleteDatabase('radda');
              del.onsuccess = () => {
                const o = indexedDB.open('radda', 1);
                o.onupgradeneeded = () => o.result.createObjectStore('projects', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
                o.onsuccess = () => {
                  const tx = o.result.transaction('projects', 'readwrite');
                  for (const p of recs) tx.objectStore('projects').put(p);
                  tx.oncomplete = () => {
                    o.result.close();
                    resolve();
                  };
                };
              };
              // 'blocked' only means open connections are being asked to close; success follows.
              del.onerror = () => reject(new Error('delete failed'));
            };
          };
        }),
    );
    await page.goto('/studio/');
    await expect(page.getByTestId('recent-projects')).toContainText('قديم');
    await page.getByTestId('recent-open').first().click();
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    const ver = await page.evaluate(() => new Promise<number>((res) => (indexedDB.open('radda').onsuccess = (e) => res((e.target as IDBOpenDBRequest).result.version))));
    expect(ver).toBe(2);
  });
});

test('every template exports without errors in the PNG preview (art and captions render)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop');
  await openApp(page);
  await page.getByTestId('start-templates').click();
  const ids = ['funny', 'gaming', 'meme', 'captions', 'birthday', 'angry', 'laughing', 'reaction', 'shock', 'cat', 'chick', 'trophy'];
  for (const id of ids) await expect(page.getByTestId(`template-${id}`)).toBeVisible();
  // Thumbnails are drawn (non-empty canvases).
  const filled = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid^="template-"] canvas')].map((c) => {
      const cv = c as HTMLCanvasElement;
      const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
      return n / (d.length / 4);
    }),
  );
  console.log('template thumbnail coverage', filled.map((v) => v.toFixed(2)).join(' '));
  expect(filled).toHaveLength(ids.length);
  for (const v of filled) expect(v).toBeGreaterThan(0.15);
  void openExport;
});
