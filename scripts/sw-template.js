/* Radda service worker (generated at build time from scripts/sw-template.js; do not edit dist/sw.js).
 *
 * - Installs with the small site shell only. The studio's own files are cached after the user has
 *   opened the studio (the page asks for it), so the landing page never downloads the editor.
 * - Never caches FFmpeg, ONNX Runtime or the background-removal model automatically, and never
 *   caches user media: those requests go straight to the network / browser cache.
 * - Pages: network first, cached copy when offline. Hashed assets: cache first.
 * - A new version waits until the user taps "Update" (no surprise reloads mid-edit).
 */
const VERSION = __VERSION__;
const SITE = __SITE__;
const STUDIO = __STUDIO__;
const SHELL = 'radda-shell-' + VERSION;
const RUNTIME = 'radda-runtime';
const RUNTIME_MAX = 160;
// Never handled (always straight to the network, never stored): the media engines, the community
// API (posts, media, sessions) and moderation pages.
const NEVER = /^\/(ffmpeg|ort|models|api|admin|en\/admin)(\/|$)/;
// Community pages are kept as one shell each (the feed and the post template), never per sticker.
const PERMALINK = /^(\/en)?\/community\/[1-9A-HJ-NP-Za-km-z]{10,16}\/$/;
// Static, content-hashed files: a Vary header (e.g. Origin on module scripts) must not hide them.
const MATCH = { ignoreVary: true };

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SITE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('radda-shell-') && k !== SHELL).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (msg === 'skip-waiting') self.skipWaiting();
  else if (msg === 'version') event.ports[0]?.postMessage(VERSION);
  else if (msg === 'cache-studio')
    event.waitUntil(
      caches.open(SHELL).then(async (c) => {
        let ok = true;
        for (const url of STUDIO) if (!(await c.match(url, MATCH))) await c.add(url).catch(() => (ok = false));
        // Tell the page the editor now opens without a connection.
        if (ok) for (const client of await self.clients.matchAll()) client.postMessage('studio-cached');
      }),
    );
});

/** Clean page key: drop the query (?example=1, ?template=…) and add the trailing slash. */
function pageKey(url) {
  let p = url.pathname;
  if (!p.endsWith('/') && !/\.[a-z0-9]+$/i.test(p)) p += '/';
  const m = PERMALINK.exec(p);
  if (m) return `${m[1] ?? ''}/community/post/`;
  return p;
}

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - RUNTIME_MAX; i++) await cache.delete(keys[i]);
}

async function page(request) {
  const url = new URL(request.url);
  const key = pageKey(url);
  try {
    const res = await fetch(request);
    if (res.ok && !res.redirected && res.type === 'basic') {
      const copy = res.clone();
      caches.open(SHELL).then((c) => c.put(key, copy));
    }
    return res;
  } catch {
    const cached = (await caches.match(key, MATCH)) || (await caches.match(key.startsWith('/en/') ? '/en/' : '/', MATCH)) || (await caches.match('/404.html', MATCH));
    return cached || Response.error();
  }
}

async function asset(request) {
  const hit = await caches.match(request, MATCH);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === 'basic') {
    const copy = res.clone();
    caches.open(RUNTIME).then(async (c) => {
      await c.put(request, copy);
      await trim(c);
    });
  }
  return res;
}

async function staleWhileRevalidate(event) {
  const { request } = event;
  const cache = await caches.open(RUNTIME);
  const hit = await cache.match(request, MATCH);
  const net = fetch(request)
    .then(async (res) => {
      if (res.ok && res.type === 'basic') {
        await cache.put(request, res.clone());
        await trim(cache);
      }
      return res;
    })
    .catch(() => hit);
  if (hit) {
    event.waitUntil(net);
    return hit;
  }
  return net;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || NEVER.test(url.pathname) || url.pathname === '/sw.js') return;
  if (request.mode === 'navigate') return event.respondWith(page(request));
  if (url.pathname.startsWith('/assets/')) return event.respondWith(asset(request));
  if (/^\/(icons|showcase)\/|^\/(icon\.svg|boot\.js|manifest\.webmanifest|og-[a-z]+\.png)$/.test(url.pathname)) return event.respondWith(staleWhileRevalidate(event));
});
