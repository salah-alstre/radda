// Full-page review screenshots of the public site (desktop + phone, ar + en, dark + light).
//   node scripts/shoot-site.mjs [outDir] [path=/] [langs=ar,en] [themes=dark]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2] ?? 'docs/site-screens');
// A page name (home, guide, …) rather than a path: Git Bash rewrites arguments that start with /.
const arg = process.argv[3] ?? 'home';
const path = arg === 'home' ? '/' : `/${arg}/`;
const langs = (process.argv[4] ?? 'ar,en').split(',');
const themes = (process.argv[5] ?? 'dark').split(',');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const sizes = [
  { name: 'desktop', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  { name: 'phone', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
];
for (const size of sizes)
  for (const lang of langs)
    for (const theme of themes) {
      const ctx = await browser.newContext({ ...size, colorScheme: theme });
      await ctx.addInitScript((t) => localStorage.setItem('radda.theme', t), theme);
      const page = await ctx.newPage();
      await page.goto(`http://localhost:4173${lang === 'en' ? '/en' : ''}${path}`);
      await page.waitForTimeout(800);
      // Scroll through so lazy sections draw, then back to the top.
      const h = await page.evaluate(() => document.body.scrollHeight);
      for (let y = 0; y < h; y += 700) {
        await page.evaluate((yy) => window.scrollTo(0, yy), y);
        await page.waitForTimeout(120);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(600);
      const file = join(out, `${size.name}-${lang}-${theme}${path === '/' ? '' : path.replace(/\//g, '-')}.png`);
      await page.screenshot({ path: file, fullPage: true });
      console.log(file);
      await ctx.close();
    }
await browser.close();
