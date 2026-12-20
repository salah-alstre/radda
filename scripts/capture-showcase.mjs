// Real screenshots of the studio for the home page's "Inside the studio" section.
// Run against a production preview:  npm run build && npx vite preview --port 4173  then
//   node scripts/capture-showcase.mjs
// Output: public/showcase/<lang>-<step>.webp (1280×800, dark theme). Everything shown is the real
// editor; the background-removal photo is an original Radda illustration on a painted scene.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const ffmpeg = require('ffmpeg-static');
const BASE = process.env.BASE ?? 'http://localhost:4173';
const OUT = resolve('public/showcase');
const TMP = resolve('fixtures/out/showcase-tmp');
mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });

const browser = await chromium.launch();

async function session(lang) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: 'dark' });
  await ctx.addInitScript((l) => {
    localStorage.setItem('radda.lang', l);
    localStorage.setItem('radda.theme', 'dark');
  }, lang);
  const page = await ctx.newPage();
  return { ctx, page };
}

async function shot(page, lang, step) {
  await page.waitForTimeout(700);
  const png = join(TMP, `${lang}-${step}.png`);
  await page.screenshot({ path: png });
  const webp = join(OUT, `${lang}-${step}.webp`);
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', png, '-c:v', 'libwebp', '-quality', '80', '-compression_level', '6', webp]);
  console.log('saved', webp);
}

/** Let the sticker play for a moment so animated texts are on screen, then pause. */
async function playTo(page, ms) {
  await page.getByTestId('play-toggle').first().click();
  await page.waitForTimeout(ms);
  await page.getByTestId('play-toggle').first().click();
}

async function openTemplate(page, id) {
  await page.goto(`${BASE}/studio/?template=${id}`);
  await page.getByTestId('stage-canvas').waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-testid="busy"]'));
}

/** An original scene: the chick illustration standing in a painted park, saved as a JPEG "photo". */
async function scenePhoto(page) {
  await page.goto(`${BASE}/templates/`);
  const b64 = await page.evaluate(async () => {
    const card = document.querySelector('[data-id="chick"] canvas');
    card.scrollIntoView();
    await new Promise((r) => setTimeout(r, 1500));
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 900;
    const x = c.getContext('2d');
    const sky = x.createLinearGradient(0, 0, 0, 900);
    sky.addColorStop(0, '#7fb6e6');
    sky.addColorStop(0.55, '#cfe6f5');
    sky.addColorStop(0.56, '#6fae5b');
    sky.addColorStop(1, '#3f7d3a');
    x.fillStyle = sky;
    x.fillRect(0, 0, 900, 900);
    x.fillStyle = 'rgba(255,255,255,0.8)';
    for (const [cx, cy, r] of [[110, 90, 50], [170, 80, 60], [230, 100, 42], [770, 70, 45], [820, 60, 50]]) {
      x.beginPath();
      x.arc(cx, cy, r, 0, Math.PI * 2);
      x.fill();
    }
    x.fillStyle = '#2f6b33';
    for (let i = 0; i < 9; i++) {
      x.beginPath();
      x.arc(60 + i * 100, 500, 70 + (i % 3) * 20, Math.PI, 0);
      x.fill();
    }
    const img = x.getImageData(0, 0, 900, 900);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 18;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n;
    }
    x.putImageData(img, 0, 0);
    x.drawImage(card, 170, 220, 560, 560);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

for (const lang of ['ar', 'en']) {
  // 1. Import video: the animated example on the timeline.
  {
    const { ctx, page } = await session(lang);
    await page.goto(`${BASE}/studio/?example=1`);
    await page.getByTestId('stage-canvas').waitFor();
    await page.getByTestId('field-end').fill('2.5');
    await page.keyboard.press('Tab');
    await shot(page, lang, 'video');
    await ctx.close();
  }
  // 2. Sound: a template with three sound layers, the sound tab open.
  {
    const { ctx, page } = await session(lang);
    await openTemplate(page, 'gaming');
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('sound-layer').nth(2).click();
    await playTo(page, 1500);
    await shot(page, lang, 'audio');
    await ctx.close();
  }
  // 3. Text: a caption selected with its style controls.
  {
    const { ctx, page } = await session(lang);
    await openTemplate(page, 'cat');
    await page.getByTestId('tab-text').click();
    await page.getByTestId('layer-row').first().locator('button').first().click();
    await playTo(page, 1400);
    await shot(page, lang, 'text');
    await ctx.close();
  }
  // 4. Background removal on an original painted scene, run for real on this device.
  {
    const { ctx, page } = await session(lang);
    const photo = await scenePhoto(page);
    await page.goto(`${BASE}/studio/`);
    await page.getByTestId('file-input').setInputFiles({ name: lang === 'ar' ? 'صوصو في الحديقة.jpg' : 'chick-in-the-park.jpg', mimeType: 'image/jpeg', buffer: photo });
    await page.getByTestId('stage-canvas').waitFor();
    await page.getByTestId('tab-background').click();
    await page.getByTestId('auto-remove').click();
    await page.getByTestId('auto-remove-done').waitFor({ timeout: 120_000 });
    await shot(page, lang, 'background');
    await ctx.close();
  }
  // 5. Chat preview.
  {
    const { ctx, page } = await session(lang);
    await openTemplate(page, 'trophy');
    await page.getByTestId('open-chat-preview').first().click();
    await page.waitForTimeout(2300);
    await shot(page, lang, 'preview');
    await ctx.close();
  }
  // 6. Export: the finished file with its own preview.
  {
    const { ctx, page } = await session(lang);
    await openTemplate(page, 'funny');
    await page.getByTestId('primary-export').first().click();
    await page.getByTestId('export-run').click();
    await page.getByTestId('export-done').waitFor({ timeout: 120_000 });
    await shot(page, lang, 'export');
    await ctx.close();
  }
}

await browser.close();
rmSync(TMP, { recursive: true, force: true });
