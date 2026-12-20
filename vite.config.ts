import { defineConfig, createServer, loadEnv, type Plugin, type Connect } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { handle as communityApi } from './server/api.ts';
import { migrate } from './server/db.ts';
import { startLocalDb } from './server/localdb.ts';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { resolve } from 'node:path';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';

// Cross-origin isolation lets the multi-threaded FFmpeg core use SharedArrayBuffer.
// Without these headers the app falls back to the single-thread core.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/**
 * vercel.json is the one source of the production headers. `vite preview` (and so every E2E test)
 * serves the same site-wide headers, CSP included; dist/_headers mirrors them for Netlify and
 * Cloudflare Pages.
 */
interface HostHeaders {
  headers: { source: string; headers: { key: string; value: string }[] }[];
}
const host = JSON.parse(readFileSync(resolve(__dirname, 'vercel.json'), 'utf8')) as HostHeaders;
const productionHeaders = Object.fromEntries(host.headers.find((h) => h.source === '/(.*)')!.headers.map((h) => [h.key, h.value]));

function headersFile(outDir: string) {
  const path = (src: string) =>
    src === '/(.*)' ? '/*' : src.replace('/(ffmpeg|ort|models)/(.*)', '/ffmpeg/*\n/ort/*\n/models/*').replace('/(showcase|icons)/(.*)', '/showcase/*\n/icons/*').replace('(.*)', '*');
  const blocks: string[] = [];
  for (const rule of host.headers)
    for (const p of path(rule.source).split('\n')) blocks.push([p, ...rule.headers.map((h) => `  ${h.key}: ${h.value}`)].join('\n'));
  writeFileSync(resolve(outDir, '_headers'), blocks.join('\n') + '\n');
}

/** Public origin for canonical/hreflang/social tags: SITE_URL, else Vercel's production domain. */
export function siteOrigin() {
  const raw = process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '') || 'http://localhost:4173';
  return raw.replace(/\/+$/, '');
}

/**
 * After the client build: render every public page (each route × language) to static HTML with
 * its own title, description, canonical/hreflang and social tags, so the site is fast and
 * readable before any script runs. The studio stays a client app (/studio/, /projects/).
 */
function prerender(): Plugin {
  let outDir = 'dist';
  return {
    name: 'radda-prerender',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    async closeBundle() {
      const server = await createServer({
        configFile: false,
        root: process.cwd(),
        logLevel: 'error',
        appType: 'custom',
        server: { middlewareMode: true, hmr: false, ws: false },
        plugins: [react()],
      });
      try {
        const mod = (await server.ssrLoadModule('/src/site/prerender.tsx')) as { renderSite: (template: string, origin: string) => { file: string; html: string }[] };
        const files = mod.renderSite(readFileSync(resolve(outDir, 'index.html'), 'utf8'), siteOrigin());
        // Preload the two fonts the first screen is set in (the subset for the page's language), so
        // the headline does not repaint late on slow phones.
        const assets = readdirSync(resolve(outDir, 'assets'));
        const font = (name: string) => assets.find((a) => a.startsWith(name) && a.endsWith('.woff2'));
        const preloads = (lang: string) =>
          ['readex-pro', 'alexandria']
            .map((f) => font(`${f}-${lang === 'ar' ? 'arabic' : 'latin'}-wght-normal-`))
            .filter(Boolean)
            .map((a) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="/assets/${a}">`)
            .join('');
        for (const f of files) {
          const to = resolve(outDir, '.' + f.file);
          mkdirSync(dirname(to), { recursive: true });
          const lang = /<html lang="en"/.test(f.html) ? 'en' : 'ar';
          writeFileSync(to, f.file.endsWith('.html') ? f.html.replace('<link rel="stylesheet"', preloads(lang) + '<link rel="stylesheet"') : f.html);
        }
        const n = files.length;
        // /projects/ opens the studio with the library: same document as /studio/.
        mkdirSync(resolve(outDir, 'projects'), { recursive: true });
        copyFileSync(resolve(outDir, 'studio/index.html'), resolve(outDir, 'projects/index.html'));
        console.log(`prerendered ${n} pages`);
        writeServiceWorker(outDir);
        headersFile(outDir);
      } finally {
        await server.close();
      }
    },
  };
}

/**
 * dist/sw.js from scripts/sw-template.js: the site shell (pages + the assets the home page links)
 * is cached at install; the studio list is cached only once the studio asks for it. The version is
 * a hash of everything listed, so any change ships as a new worker.
 */
function writeServiceWorker(outDir: string) {
  const linked = (html: string) => [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  const home = readFileSync(resolve(outDir, 'index.html'), 'utf8');
  const homeEn = readFileSync(resolve(outDir, 'en/index.html'), 'utf8');
  const site = [...new Set(['/', '/en/', '/404.html', '/boot.js', '/manifest.webmanifest', '/icon.svg', '/icons/icon-192.png', ...linked(home), ...linked(homeEn)])];
  const code = readdirSync(resolve(outDir, 'assets')).filter((f) => /\.(js|css)$/.test(f)).map((f) => '/assets/' + f);
  const studio = [...new Set(['/studio/', '/projects/', ...code])].filter((u) => !site.includes(u));
  const hash = createHash('sha256');
  for (const u of [...site, ...studio]) {
    const file = resolve(outDir, '.' + (u.endsWith('/') ? u + 'index.html' : u));
    hash.update(u).update(readFileSync(file));
  }
  const version = hash.digest('hex').slice(0, 12);
  const sw = readFileSync(resolve(process.cwd(), 'scripts/sw-template.js'), 'utf8')
    .replace('__VERSION__', JSON.stringify(version))
    .replace('__SITE__', JSON.stringify(site))
    .replace('__STUDIO__', JSON.stringify(studio));
  writeFileSync(resolve(outDir, 'sw.js'), sw);
  console.log(`service worker ${version}: ${site.length} shell + ${studio.length} studio files`);
}

/**
 * مجتمع ردّة in `vite dev` and `vite preview`: the same API handler as the Vercel function, mounted
 * at /api, plus the permalink rewrite (/community/<id>/ → the post page). Settings come from
 * .env.local (see .env.example). With RADDA_LOCAL_DB set (a folder, or `memory` for tests) and no
 * DATABASE_URL, a local Postgres (PGlite) is started and migrated. Without either, the API answers
 * "community unavailable" and everything else keeps working.
 */
const COMMUNITY_ENV = ['DATABASE_URL', 'DATABASE_POOL_MAX', 'STORAGE_DRIVER', 'STORAGE_DIR', 'STORAGE_BUCKET', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'RATE_SALT', 'CRON_SECRET', 'RADDA_LOCAL_DB', 'RADDA_LOCAL_DB_PORT', 'RADDA_DEV_TOOLS'];
export const PERMALINK = /^(\/en)?\/community\/([1-9A-HJ-NP-Za-km-z]{10,16})\/?(\?.*)?$/;

function toRequest(req: IncomingMessage): Request {
  const url = `http://${req.headers.host ?? 'localhost'}${req.url}`;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  else if (Array.isArray(v)) headers.set(k, v.join(', '));
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : (Readable.toWeb(req) as ReadableStream);
  return new Request(url, { method: req.method, headers, body, duplex: 'half' } as RequestInit);
}

async function send(res: ServerResponse, r: Response) {
  res.statusCode = r.status;
  r.headers.forEach((v, k) => res.setHeader(k, v));
  res.end(Buffer.from(await r.arrayBuffer()));
}

function communityServer(mode: string): Plugin {
  let ready: Promise<void> | null = null;
  let stop: (() => Promise<void>) | null = null;
  const setup = () =>
    (ready ??= (async () => {
      const env = loadEnv(mode, process.cwd(), '');
      for (const k of COMMUNITY_ENV) if (env[k] && !process.env[k]) process.env[k] = env[k];
      if (!process.env.DATABASE_URL && process.env.RADDA_LOCAL_DB) {
        const dir = process.env.RADDA_LOCAL_DB === 'memory' ? null : process.env.RADDA_LOCAL_DB;
        const db = await startLocalDb({ dataDir: dir, port: Number(process.env.RADDA_LOCAL_DB_PORT ?? 54329) });
        stop = db.stop;
        process.env.DATABASE_URL = db.url;
        process.env.DATABASE_POOL_MAX = '1';
        process.env.RADDA_LOCAL_BACKEND = '1';
        process.env.STORAGE_DRIVER ??= 'fs';
        process.env.STORAGE_DIR ??= dir ? resolve(dir, '..', 'storage') : resolve('.local', 'test-storage-' + Date.now());
        await migrate();
        console.log(`community: local Postgres (PGlite) on ${db.url.replace(/\/\/.*@/, '//')}${dir ? '' : ' (in memory)'}`);
      }
    })());
  const middleware = (preview: boolean): Connect.NextHandleFunction => async (req, res, next) => {
    const url = req.url ?? '/';
    if (url === '/api' || url.startsWith('/api/') || url.startsWith('/api?')) {
      try {
        await setup();
        await send(res, await communityApi(toRequest(req)));
      } catch (e) {
        next(e);
      }
      return;
    }
    if (preview) {
      const m = PERMALINK.exec(url);
      if (m) req.url = `${m[1] ?? ''}/community/post/${m[3] ?? ''}`;
    }
    next();
  };
  return {
    name: 'radda-community',
    configureServer(server) {
      server.middlewares.use(middleware(false));
      server.httpServer?.on('close', () => void stop?.());
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware(true));
      server.httpServer?.on('close', () => void stop?.());
    },
  };
}

/** Dev server: /projects/ is the studio document, as in the build. */
function devRoutes(): Plugin {
  return {
    name: 'radda-dev-routes',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && /^\/projects\/?(\?|$)/.test(req.url)) req.url = req.url.replace(/^\/projects\/?/, '/studio/');
        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: '/',
  plugins: [react(), tailwindcss(), prerender(), devRoutes(), communityServer(mode), ...(mode === 'https' ? [basicSsl()] : [])],
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
  server: { headers: isolationHeaders },
  preview: { headers: productionHeaders },
  build: {
    target: 'es2020',
    sourcemap: false,
    rollupOptions: {
      input: {
        site: resolve(__dirname, 'index.html'),
        studio: resolve(__dirname, 'studio/index.html'),
      },
    },
  },
  worker: { format: 'es' },
}));
