// Lighthouse on the production build (needs the preview server on :4173), with Playwright's
// Chromium. Mobile (default Lighthouse throttling) and desktop, for each page given.
//   node scripts/lighthouse.mjs [outDir] [paths...]
import { chromium } from '@playwright/test';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import desktop from 'lighthouse/core/config/desktop-config.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2] ?? 'docs/lighthouse');
const paths = process.argv.slice(3).length ? process.argv.slice(3) : ['home', 'en', 'guide', 'studio'];
const url = (p) => 'http://localhost:4173' + (p === 'home' ? '/' : `/${p}/`);
mkdirSync(out, { recursive: true });
const chrome = await chromeLauncher.launch({ chromePath: chromium.executablePath(), chromeFlags: ['--headless=new', '--no-sandbox'] });
const rows = [];
for (const p of paths)
  for (const form of ['mobile', 'desktop']) {
    const r = await lighthouse(url(p), { port: chrome.port, output: 'html', logLevel: 'error' }, form === 'desktop' ? desktop : undefined);
    const c = r.lhr.categories;
    const a = r.lhr.audits;
    rows.push({ page: p, form, perf: Math.round(c.performance.score * 100), a11y: Math.round(c.accessibility.score * 100), bp: Math.round(c['best-practices'].score * 100), seo: Math.round(c.seo.score * 100), lcp: a['largest-contentful-paint'].displayValue, cls: a['cumulative-layout-shift'].displayValue, tbt: a['total-blocking-time'].displayValue });
    writeFileSync(join(out, `${p}-${form}.html`), r.report);
    const failing = Object.values(a).filter((x) => x.score !== null && x.score < 0.9 && x.scoreDisplayMode !== 'informative' && x.scoreDisplayMode !== 'manual' && x.scoreDisplayMode !== 'notApplicable').map((x) => `${x.id}(${x.score})`);
    console.log(`${p} ${form}: perf ${rows.at(-1).perf} a11y ${rows.at(-1).a11y} bp ${rows.at(-1).bp} seo ${rows.at(-1).seo} | LCP ${rows.at(-1).lcp} CLS ${rows.at(-1).cls} TBT ${rows.at(-1).tbt}\n   below 0.9: ${failing.join(' ')}`);
  }
writeFileSync(join(out, 'summary.json'), JSON.stringify(rows, null, 2));
await chrome.kill();
