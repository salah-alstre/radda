// Writes 640-px-wide copies of the showcase screenshots (public/showcase/*-640.webp) for phones.
// Resizing runs in Playwright's Chromium (high-quality canvas scaling), so no image library is needed.
import { chromium } from 'playwright';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve('public/showcase');
const files = readdirSync(dir).filter((f) => f.endsWith('.webp') && !f.endsWith('-640.webp'));
const browser = await chromium.launch();
const page = await browser.newPage();
for (const f of files) {
  const src = 'data:image/webp;base64,' + readFileSync(resolve(dir, f)).toString('base64');
  const b64 = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const w = 640;
    const h = Math.round((img.naturalHeight / img.naturalWidth) * w);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, w, h);
    const blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.82));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (const b of buf) s += String.fromCharCode(b);
    return btoa(s);
  }, src);
  const out = f.replace(/\.webp$/, '-640.webp');
  writeFileSync(resolve(dir, out), Buffer.from(b64, 'base64'));
  console.log(out, Math.round(Buffer.from(b64, 'base64').length / 1024) + ' KB');
}
await browser.close();
