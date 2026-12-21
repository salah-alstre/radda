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

/**
 * Preview deployments use the same database and storage as production (one set of variables for
 * both), so a preview only reads: no posts, likes, reports, moderation or cleanup, no migrations,
 * and no change to the storage bucket. RADDA_PREVIEW_WRITES=1 lifts this for a preview that has
 * its own, separate backend.
 */
export const previewReadOnly = () => process.env.VERCEL_ENV === 'preview' && process.env.RADDA_PREVIEW_WRITES !== '1';
const NO_STORE = { 'Cache-Control': 'no-store' };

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
    const readOnly = previewReadOnly();
    if (readOnly && ((req.method !== 'GET' && req.method !== 'HEAD') || path.startsWith('/api/cron/'))) return Response.json({ error: 'paused' }, { status: 503, headers: NO_STORE });
    if (databaseUrl() && process.env.RADDA_AUTO_MIGRATE !== '0' && !readOnly) {
      try {
        await prepare();
      } catch {
        if (path === '/api/community/status') return Response.json({ available: false, uploadsPaused: true, reviewRequired: false, local: false }, { headers: { 'Cache-Control': 'no-store' } });
        return Response.json({ error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
    }
    const res = await handle(req);
    if (readOnly && path === '/api/community/status' && res.ok) {
      // The studio then explains that posting is paused instead of offering it.
      const s = (await res.json()) as Record<string, unknown>;
      return Response.json({ ...s, uploadsPaused: true, preview: true }, { headers: NO_STORE });
    }
    return res;
  },
};
