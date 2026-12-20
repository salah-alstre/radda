// Renders the Radda mark (public/icon.svg) into the PNG icons the manifest and iOS need.
//   node scripts/make-icons.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const svg = readFileSync('public/icon.svg', 'utf8');
// Full-bleed version: the same mark on a square background (iOS and maskable icons add their own
// rounding/cropping). The mark is scaled into the central safe zone for maskable icons.
const bleed = (scale) =>
  svg
    .replace('<rect width="64" height="64" rx="16" fill="url(#b)"/>', '<rect width="64" height="64" fill="url(#b)"/>')
    .replace(/(<path d="M22 13h20[^>]*\/>)(<g[\s\S]*?<\/g>)/, `<g transform="translate(32 32) scale(${scale}) translate(-32 -33)">$1$2</g>`);

const jobs = [
  { file: 'icon-192.png', size: 192, src: svg },
  { file: 'icon-512.png', size: 512, src: svg },
  { file: 'maskable-512.png', size: 512, src: bleed(0.78) },
  { file: 'apple-touch-icon.png', size: 180, src: bleed(0.92) },
  { file: 'favicon-32.png', size: 32, src: svg },
];
const b = await chromium.launch();
const p = await b.newPage();
for (const j of jobs) {
  await p.setViewportSize({ width: j.size, height: j.size });
  await p.setContent(`<html><body style="margin:0;background:transparent">${j.src.replace('<svg ', `<svg width="${j.size}" height="${j.size}" `)}</body></html>`);
  await p.screenshot({ path: `public/icons/${j.file}`, omitBackground: true, clip: { x: 0, y: 0, width: j.size, height: j.size } });
  console.log(j.file);
}
await b.close();
