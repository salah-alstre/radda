// Social preview images (1200×630) drawn with the site's own fonts, colours and sticker art.
// Needs the preview server (npm run build && npx vite preview --port 4173).
//   node scripts/make-og.mjs   → public/og-ar.png, public/og-en.png
import { chromium } from '@playwright/test';

const BASE = process.env.BASE ?? 'http://localhost:4173';
const b = await chromium.launch();
for (const lang of ['ar', 'en']) {
  const page = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  await page.goto(`${BASE}${lang === 'en' ? '/en/' : '/'}`);
  await page.evaluate(() => document.fonts.ready);
  // Hero stickers in page order: laugh, cat (in the chat), bubble, heart, wow (floating).
  const all = await page.evaluate(() => [...document.querySelectorAll('[data-testid=hero-visual] svg[viewBox="0 0 200 200"]')].map((s) => s.outerHTML));
  const art = [all[2], all[0], all[3], all[1]];
  const t =
    lang === 'ar'
      ? { h: 'خلّي ملصقاتك تحكي.', s: 'ملصقات واتساب بصوتك — مجانًا، بلا حساب، وعلى جهازك.', b: 'ردّة' }
      : { h: 'Make your stickers speak.', s: 'WhatsApp stickers with your sound. Free, no account, on your device.', b: 'Radda' };
  await page.evaluate(
    ({ art, t, lang }) => {
      document.documentElement.dataset.theme = 'dark';
      document.body.innerHTML = `
      <div style="position:fixed;inset:0;overflow:hidden;background:#070a09;display:flex;align-items:center;padding:0 80px;box-sizing:border-box;direction:${lang === 'ar' ? 'rtl' : 'ltr'}">
        <div style="position:absolute;inset:-30%;background:radial-gradient(40% 45% at ${lang === 'ar' ? '78%' : '22%'} 40%,rgb(47 224 160/.30),transparent 70%),radial-gradient(35% 40% at ${lang === 'ar' ? '20%' : '80%'} 70%,rgb(13 159 110/.35),transparent 70%)"></div>
        <div style="position:relative;flex:1;max-width:640px">
          <div style="display:flex;align-items:center;gap:14px;margin-bottom:34px">
            <img src="/icon.svg" width="64" height="64" alt="">
            <span class="display" style="font-size:40px;font-weight:700;color:#eef5f2">${t.b}</span>
          </div>
          <div class="display" style="font-size:${lang === 'ar' ? 84 : 76}px;line-height:1.05;font-weight:800;color:#eef5f2">${t.h}</div>
          <div style="margin-top:26px;font-size:30px;line-height:1.45;color:rgb(238 245 242/.75)">${t.s}</div>
        </div>
        <div style="position:relative;width:420px;height:470px;flex-shrink:0">
          <div style="position:absolute;inset:18%;border-radius:50%;background:rgb(47 224 160/.25);filter:blur(60px)"></div>
          <div style="position:absolute;width:250px;inset-inline-start:85px;top:95px;rotate:-4deg">${art[0] ?? ''}</div>
          <div style="position:absolute;width:150px;inset-inline-start:0;top:10px;rotate:-12deg">${art[1] ?? ''}</div>
          <div style="position:absolute;width:140px;inset-inline-end:0;top:0;rotate:12deg">${art[2] ?? ''}</div>
          <div style="position:absolute;width:160px;inset-inline-end:10px;bottom:10px;rotate:8deg">${art[3] ?? ''}</div>
        </div>
      </div>`;
    },
    { art, t, lang },
  );
  await page.waitForTimeout(300);
  await page.screenshot({ path: `public/og-${lang}.png` });
  console.log(`public/og-${lang}.png`);
  await page.close();
}
await b.close();
