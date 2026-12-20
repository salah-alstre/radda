// README media, recorded from the real app (Playwright + ffmpeg-static). Run against a local
// release build with the in-memory community backend, so every post shown is synthetic test data:
//
//   npm run build
//   $env:RADDA_LOCAL_DB='memory'; $env:RADDA_DEV_TOOLS='1'; npx vite preview --port 4176 --strictPort
//   node scripts/capture-readme.mjs [baseUrl=http://localhost:4176] [parts=banner,studio,community,gallery,demo]
//
// Output: docs/assets/readme/ (committed). Raw recordings go to docs/assets/readme/raw/ (ignored).
// Media used: a generated gradient clip and the studio's built-in example. No personal media,
// accounts or browser chrome appear in any capture.
import { chromium } from '@playwright/test';
import ffmpegPath from 'ffmpeg-static';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4176';
const PARTS = new Set((process.argv[3] ?? 'banner,studio,community,gallery,demo').split(','));
const OUT = resolve('docs/assets/readme');
const RAW = join(OUT, 'raw');
mkdirSync(RAW, { recursive: true });
const ff = (args) => execFileSync(ffmpegPath, ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A synthetic 4-second clip with sound: moving gradient + tone. Nobody's personal media.
const CLIP = join(RAW, 'demo-clip.mp4');
ff(['-f', 'lavfi', '-i', 'gradients=s=720x720:c0=0x0e2a22:c1=0x3ee0a6:c2=0x1d4b6e:c3=0xf0b153:n=4:speed=0.04:d=4:r=30', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=4,volume=0.3', '-vf', "drawbox=x='260+120*sin(2*PI*t/4)':y='260+80*cos(2*PI*t/4)':w=200:h=200:color=white@0.25:t=fill", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', CLIP]);

/** A visible pointer for recordings (headless video has none); follows real mouse events. */
const CURSOR = () => {
  addEventListener('DOMContentLoaded', () => {
    const c = document.createElement('div');
    c.style.cssText = 'position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(255,255,255,.85);border:2px solid #04140d;box-shadow:0 2px 10px rgba(0,0,0,.45);z-index:2147483647;pointer-events:none;transition:transform .12s;transform:translate(-100px,-100px)';
    document.documentElement.appendChild(c);
    let x = -100, y = -100, s = 1;
    const put = () => (c.style.transform = `translate(${x}px,${y}px) scale(${s})`);
    addEventListener('pointermove', (e) => ((x = e.clientX), (y = e.clientY), put()), true);
    addEventListener('pointerdown', () => ((s = 0.7), put()), true);
    addEventListener('pointerup', () => ((s = 1), put()), true);
  });
};

const browser = await chromium.launch();

async function context(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', deviceScaleFactor: 1, acceptDownloads: true, ...opts });
  await ctx.addInitScript((lang) => {
    localStorage.setItem('radda.lang', lang);
    localStorage.setItem('radda.theme', 'dark');
  }, opts.lang ?? 'en');
  return ctx;
}

/** Records `fn` and returns the video path with the [from, to] seconds worth keeping. */
async function record(name, fn, size = { width: 1280, height: 800 }) {
  const dir = join(RAW, `${name}-video`);
  rmSync(dir, { recursive: true, force: true });
  const ctx = await context({ recordVideo: { dir, size }, viewport: size });
  await ctx.addInitScript(CURSOR);
  const page = await ctx.newPage();
  const t0 = Date.now();
  const marks = {};
  await fn(page, (k) => (marks[k] = (Date.now() - t0) / 1000));
  await ctx.close();
  const file = join(dir, readdirSync(dir).find((f) => f.endsWith('.webm')));
  return { file, marks };
}

function toGif(src, from, to, out, width = 960, fps = 12) {
  ff(['-ss', String(from), '-to', String(to), '-i', src, '-vf', `fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, out]);
}

/** One synthetic community post, published through the real UI (test backend only). */
async function publishExample(title, { caption, fx, category = 'funny' } = {}) {
  const ctx = await context();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/studio/?example=1`);
  await page.getByTestId('stage-canvas').waitFor();
  await page.waitForTimeout(800);
  if (caption) {
    await page.getByTestId('tab-text').click();
    await page.getByTestId('layer-row').first().getByRole('button').first().click();
    await page.getByTestId('caption-input').fill(caption);
  }
  if (fx) {
    await page.getByTestId('tab-audio').click();
    await page.getByTestId(`fx-${fx}`).click();
  }
  await page.getByTestId('primary-export').click();
  await page.getByTestId('workflow-video').click();
  await page.getByTestId('export-run').click();
  const anyway = page.getByTestId('export-anyway');
  await page.getByTestId('export-done').or(anyway).waitFor({ timeout: 150_000 });
  if (await anyway.isVisible()) await anyway.click();
  await page.getByTestId('export-done').waitFor({ timeout: 150_000 });
  await page.getByTestId('visibility-public').check();
  await page.getByTestId('publish-title').fill(title);
  await page.getByTestId(`publish-cat-${category}`).locator('xpath=..').click();
  await page.getByTestId('publish-editable').check();
  await page.getByTestId('publish-base-preview').waitFor({ timeout: 120_000 });
  await page.getByTestId('publish-consent').check();
  await page.getByTestId('publish-run').click();
  await page.getByTestId('publish-done').waitFor({ timeout: 60_000 });
  const id = (await page.getByTestId('publish-link').innerText()).match(/community\/([1-9A-HJ-NP-Za-km-z]{10,16})\//)[1];
  await ctx.close();
  return id;
}

// ── Banner ───────────────────────────────────────────────────────────────────────────────────
if (PARTS.has('banner')) {
  const font = (f) => readFileSync(`node_modules/@fontsource/tajawal/files/${f}`).toString('base64');
  const icon = readFileSync('public/icon.svg', 'utf8');
  const BARS = 36;
  const html = `<!doctype html><html><head><style>
    @font-face{font-family:T;font-weight:800;src:url(data:font/woff2;base64,${font('tajawal-latin-800-normal.woff2')})}
    @font-face{font-family:T;font-weight:800;src:url(data:font/woff2;base64,${font('tajawal-arabic-800-normal.woff2')});unicode-range:U+0600-06FF}
    @font-face{font-family:T;font-weight:500;src:url(data:font/woff2;base64,${font('tajawal-latin-500-normal.woff2')})}
    html,body{margin:0}
    body{width:1280px;height:400px;overflow:hidden;font-family:T,sans-serif;color:#e8efeb;
      background:radial-gradient(900px 420px at 85% 120%,rgba(62,224,166,.20),transparent 60%),radial-gradient(700px 360px at 0% -20%,rgba(62,224,166,.10),transparent 60%),#0b0f0d}
    .wrap{position:absolute;inset:0;display:flex;align-items:center;gap:44px;padding:0 84px}
    .mark{width:132px;height:132px;flex:none;filter:drop-shadow(0 18px 40px rgba(62,224,166,.25))}
    .mark svg{width:100%;height:100%}
    h1{margin:0;font-size:84px;line-height:1;font-weight:800;letter-spacing:-1px}
    h1 span{color:#3ee0a6;margin-inline-start:18px;font-size:72px}
    p{margin:14px 0 0;font-size:27px;font-weight:500;color:#b9c5bf}
    .wave{position:absolute;right:84px;top:108px;display:flex;align-items:center;gap:6px;height:120px}
    .wave i{display:block;width:7px;border-radius:4px;background:linear-gradient(#6ff0c0,#2fd497)}
  </style></head><body><div class="wrap"><div class="mark">${icon}</div><div>
    <h1>Radda<span>ردّة</span></h1>
    <p>WhatsApp stickers with your sound — made in the browser.</p></div></div>
    <div class="wave">${'<i></i>'.repeat(BARS)}</div>
    <script>
      const bars=[...document.querySelectorAll('.wave i')];
      // Rest shape: a calm, symmetric waveform.
      const rest=bars.map((_,i)=>{const x=i/(bars.length-1);return 14+46*Math.pow(Math.sin(Math.PI*x),2)*(0.55+0.45*Math.abs(Math.sin(i*1.7)))});
      window.frame=(t)=>{ // t in seconds; lively at first, settles to rest by ~2.6 s
        const k=Math.max(0,1-t/2.6), e=k*k*(3-2*k);
        bars.forEach((b,i)=>{const live=60+50*Math.sin(t*9+i*0.55)*Math.cos(t*4.3-i*0.31);b.style.height=(rest[i]*(1-e)+Math.max(8,live)*e).toFixed(1)+'px';});
      };
      frame(0);
    </script></body></html>`;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 400 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  const frames = join(RAW, 'banner-frames');
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const FPS = 20, N = Math.round(3.2 * FPS);
  for (let i = 0; i < N; i++) {
    await page.evaluate((t) => window.frame(t), i / FPS);
    await page.screenshot({ path: join(frames, `f${String(i).padStart(3, '0')}.png`) });
  }
  await page.evaluate(() => window.frame(10));
  await page.screenshot({ path: join(OUT, 'banner.png') });
  await ctx.close();
  // Plays once and stays on the settled frame (-loop -1).
  ff(['-framerate', String(FPS), '-i', join(frames, 'f%03d.png'), '-vf', 'split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none', '-loop', '-1', join(OUT, 'banner.gif')]);
  console.log('banner.gif, banner.png');
}

// ── Studio walkthrough: import clip → Arabic caption, dragged → sound → preview ──────────────
if (PARTS.has('studio')) {
  const { file, marks } = await record('studio', async (page, mark) => {
    await page.goto(`${BASE}/studio/`);
    await page.getByTestId('try-example').waitFor();
    await page.waitForTimeout(1200);
    mark('start');
    await page.mouse.move(640, 420, { steps: 8 });
    await page.waitForTimeout(500);
    await page.getByTestId('file-input').setInputFiles(CLIP);
    await page.getByTestId('stage-canvas').waitFor();
    await page.getByTestId('busy').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(900);
    await page.getByTestId('tab-text').click();
    await page.waitForTimeout(300);
    await page.getByTestId('add-caption').click();
    const input = page.getByTestId('caption-input');
    await input.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('يا سلام!', { delay: 90 });
    await page.waitForTimeout(400);
    const box = await page.getByTestId('selection-box').boundingBox();
    const stage = await page.getByTestId('stage-canvas').boundingBox();
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(from.x, from.y, { steps: 10 });
    await page.mouse.down();
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height * 0.22, { steps: 22 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    await page.getByTestId('tab-audio').click();
    await page.waitForTimeout(500);
    await page.getByTestId('fx-pop').click();
    await page.waitForTimeout(600);
    await page.getByTestId('play-toggle').click();
    await page.waitForTimeout(2600);
    mark('end');
  });
  toGif(file, marks.start, marks.end, join(OUT, 'studio-walkthrough.gif'));
  console.log('studio-walkthrough.gif', (marks.end - marks.start).toFixed(1), 's');
}

// ── Community: synthetic posts, then Remix → customize ───────────────────────────────────────
let mainPost = null;
if (PARTS.has('community') || PARTS.has('gallery')) {
  const reset = await fetch(`${BASE}/api/_dev/reset`, { method: 'POST', headers: { 'X-Radda': '1', Origin: BASE, 'Content-Type': 'application/json' }, body: '{}' });
  if (!reset.ok) throw new Error('needs the local test backend (RADDA_LOCAL_DB=memory, RADDA_DEV_TOOLS=1)');
  await publishExample('Coffee first', { caption: 'قهوة أولاً ☕', fx: 'bell', category: 'reactions' });
  await publishExample('Weekend mood', { caption: 'أخيراً الويكند!', fx: 'tada', category: 'funny' });
  mainPost = await publishExample('Wow, really?', { category: 'funny' });
  console.log('synthetic posts published on the local test backend');
}

if (PARTS.has('community')) {
  const { file, marks } = await record('community', async (page, mark) => {
    await page.goto(`${BASE}/en/community/`);
    await page.getByTestId('community-card').first().waitFor();
    await page.waitForTimeout(1200);
    mark('start');
    const card = page.locator(`[data-testid="community-card"][data-id="${mainPost}"]`);
    await card.getByTestId('play-sticker').click();
    await page.waitForTimeout(1600);
    await card.getByTestId('open-detail').click();
    await page.getByTestId('detail-sheet').waitFor();
    await page.waitForTimeout(900);
    await page.getByTestId('detail-sheet').getByTestId('remix').click();
    await page.getByTestId('remix-ready').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(900);
    await page.getByTestId('tab-text').click();
    await page.getByTestId('layer-row').first().getByRole('button').first().click();
    const input = page.getByTestId('caption-input');
    await input.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('My turn!', { delay: 80 });
    await page.waitForTimeout(500);
    await page.getByTestId('tab-audio').click();
    await page.waitForTimeout(400);
    await page.getByTestId('fx-boing').click();
    await page.waitForTimeout(500);
    await page.getByTestId('play-toggle').click();
    await page.waitForTimeout(2200);
    mark('end');
  });
  toGif(file, marks.start, marks.end, join(OUT, 'community-remix.gif'));
  console.log('community-remix.gif', (marks.end - marks.start).toFixed(1), 's');
}

// ── Gallery ──────────────────────────────────────────────────────────────────────────────────
if (PARTS.has('gallery')) {
  const shot = async (name, url, { lang = 'en', size, prepare } = {}) => {
    const ctx = await context({ lang, ...(size ?? {}) });
    const page = await ctx.newPage();
    await page.goto(`${BASE}${url}`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(900);
    if (prepare) await prepare(page);
    await page.screenshot({ path: join(RAW, `${name}.png`) });
    await ctx.close();
    // Lossless re-encode with a smaller palette-free deflate.
    ff(['-i', join(RAW, `${name}.png`), '-compression_level', '9', join(OUT, `${name}.png`)]);
    console.log(`${name}.png`);
  };
  const studio = async (page) => {
    await page.getByTestId('file-input').setInputFiles(CLIP);
    await page.getByTestId('stage-canvas').waitFor();
    await page.waitForTimeout(1200);
    await page.getByTestId('tab-text').click();
    await page.getByTestId('add-caption').click();
    await page.getByTestId('caption-input').fill('يا سلام!');
    await page.getByTestId('tab-audio').click();
    await page.getByTestId('fx-pop').click();
    await page.waitForTimeout(700);
  };
  await shot('home', '/en/');
  await shot('studio', '/studio/', { prepare: studio });
  await shot('community', '/en/community/', { prepare: (p) => p.getByTestId('community-card').first().waitFor() });
  await shot('home-ar', '/', { lang: 'ar' });
  await shot('mobile-editor', '/studio/', {
    size: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    prepare: async (page) => {
      await page.getByTestId('file-input').setInputFiles(CLIP);
      await page.getByTestId('stage-canvas').waitFor();
      await page.waitForTimeout(1200);
      await page.getByTestId('tab-text').click();
      await page.getByTestId('add-caption').click();
      await page.getByTestId('caption-input').fill('يا سلام!');
      await page.getByTestId('caption-input').blur();
      await page.waitForTimeout(600);
    },
  });
}

// ── Demo sticker: the studio's built-in example, exported locally as MP4 ─────────────────────
if (PARTS.has('demo')) {
  const ctx = await context();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/studio/?example=1`);
  await page.getByTestId('stage-canvas').waitFor();
  await page.getByTestId('primary-export').click();
  await page.getByTestId('workflow-video').click();
  await page.getByTestId('export-run').click();
  const anyway = page.getByTestId('export-anyway');
  await page.getByTestId('export-done').or(anyway).waitFor({ timeout: 150_000 });
  if (await anyway.isVisible()) await anyway.click();
  await page.getByTestId('export-done').waitFor({ timeout: 150_000 });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-mp4').click()]);
  const raw = join(RAW, 'demo-raw.mp4');
  await dl.saveAs(raw);
  await ctx.close();
  // Same streams, no metadata (no tool names, dates or paths).
  ff(['-i', raw, '-map', '0', '-c', 'copy', '-map_metadata', '-1', '-fflags', '+bitexact', '-movflags', '+faststart', join(RAW, 'demo-clean.mp4')]);
  renameSync(join(RAW, 'demo-clean.mp4'), join(OUT, 'demo-sticker.mp4'));
  console.log('demo-sticker.mp4');
}

await browser.close();
