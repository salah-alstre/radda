// Vercel function entry (bundled into api/index.js by scripts/build-api.mjs). vercel.json rewrites
// /api/<path> to this single function and also passes the path as `__path`, so routing works
// whether the platform hands over the original or the rewritten URL.
import { handle } from './api.ts';
import { databaseUrl, migrate } from './db.ts';
// Embedded at build time by scripts/build-api.mjs (the function has no server/ folder).
import MIGRATIONS from 'virtual:radda-migrations';

export function restorePath(req: Request): Request {
  const url = new URL(req.url);
  const rewritten = url.searchParams.get('__path');
  if (rewritten === null) return req;
  url.searchParams.delete('__path');
  if (!url.pathname.startsWith('/api/') || url.pathname === '/api/' || url.pathname === '/api') url.pathname = '/api/' + rewritten.replace(/^\/+/, '');
  return new Request(url, req);
}

// The local test helpers (/api/_dev/*) never run on the hosted function, whatever its variables say.
const DEV_ONLY = /^\/api\/_dev(\/|$)/;

// A new database is set up on first use (forward-only migrations, under a lock). Set
// RADDA_AUTO_MIGRATE=0 to apply them only with `npm run community:migrate`.
let ready: Promise<unknown> | null = null;
const prepare = () =>
  (ready ??= migrate(MIGRATIONS).catch((e: Error) => {
    ready = null;
    console.error('community: migration failed', e.name, (e as { code?: string }).code ?? '');
    throw e;
  }));

export default {
  async fetch(request: Request) {
    const req = restorePath(request);
    const path = new URL(req.url).pathname;
    if (DEV_ONLY.test(path)) return Response.json({ error: 'not-found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    if (databaseUrl() && process.env.RADDA_AUTO_MIGRATE !== '0') {
      try {
        await prepare();
      } catch {
        if (path === '/api/community/status') return Response.json({ available: false, uploadsPaused: true, reviewRequired: false, local: false }, { headers: { 'Cache-Control': 'no-store' } });
        return Response.json({ error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
    }
    return handle(req);
  },
};
