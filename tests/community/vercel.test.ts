// The hosted entry point: path restoration and the hard block on local test helpers.
import { describe, expect, it } from 'vitest';
import entry, { restorePath } from '../../server/vercel.ts';

describe('vercel entry', () => {
  it('restores the original path from the rewrite', () => {
    expect(new URL(restorePath(new Request('https://x.test/api?__path=community/status')).url).pathname).toBe('/api/community/status');
    expect(new URL(restorePath(new Request('https://x.test/api/community/posts?__path=community/posts&q=a')).url).search).toBe('?q=a');
  });

  it('never runs /api/_dev/* in production, even with the dev flags set', async () => {
    const saved = { tools: process.env.RADDA_DEV_TOOLS, local: process.env.RADDA_LOCAL_BACKEND };
    process.env.RADDA_DEV_TOOLS = '1';
    process.env.RADDA_LOCAL_BACKEND = '1';
    try {
      for (const url of ['https://x.test/api?__path=_dev/reset', 'https://x.test/api/_dev/admin', 'https://x.test/api?__path=_dev']) {
        const r = await entry.fetch(new Request(url, { method: 'POST', headers: { 'X-Radda': '1', Origin: 'https://x.test' }, body: '{}' }));
        expect(r.status).toBe(404);
      }
    } finally {
      process.env.RADDA_DEV_TOOLS = saved.tools;
      process.env.RADDA_LOCAL_BACKEND = saved.local;
      if (saved.tools === undefined) delete process.env.RADDA_DEV_TOOLS;
      if (saved.local === undefined) delete process.env.RADDA_LOCAL_BACKEND;
    }
  });
});

describe('preview deployments (shared production backend)', () => {
  it('refuse every write and the cleanup job, and report posting as paused', async () => {
    const saved = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = 'preview';
    try {
      for (const [method, url] of [
        ['POST', 'https://x.test/api/community/uploads'],
        ['PUT', 'https://x.test/api/community/uploads/0e1c2b9a-0000-4000-8000-000000000000/alpha'],
        ['POST', 'https://x.test/api/community/posts/AbCdEfGhJk/like'],
        ['DELETE', 'https://x.test/api/community/posts/AbCdEfGhJk'],
        ['POST', 'https://x.test/api/admin/login'],
        ['GET', 'https://x.test/api/cron/cleanup'],
      ]) {
        const r = await entry.fetch(new Request(url, { method, headers: { 'X-Radda': '1', Origin: 'https://x.test' }, body: method === 'GET' ? undefined : '{}' }));
        expect(r.status, `${method} ${url}`).toBe(503);
        expect(await r.json()).toEqual({ error: 'paused' });
      }
      const st = await entry.fetch(new Request('https://x.test/api/community/status'));
      expect((await st.json()).uploadsPaused).toBe(true);
    } finally {
      if (saved === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = saved;
    }
  });
});

describe('hosted configuration', () => {
  it('reads the Vercel/Supabase connection and keeps only sslmode', async () => {
    const { databaseUrl } = await import('../../server/db.ts');
    const saved = { d: process.env.DATABASE_URL, p: process.env.POSTGRES_URL };
    try {
      delete process.env.DATABASE_URL;
      process.env.POSTGRES_URL = 'postgres://postgres.ref:pw@aws-0-x.pooler.supabase.com:6543/postgres?sslmode=require&supa=base-pooler.x';
      expect(databaseUrl()).toBe('postgres://postgres.ref:pw@aws-0-x.pooler.supabase.com:6543/postgres?sslmode=require');
      process.env.POSTGRES_URL = 'postgres://u:p@db.example.com:5432/postgres';
      expect(databaseUrl()).toContain('sslmode=require');
      process.env.POSTGRES_URL = 'postgres://u:p@127.0.0.1:54329/postgres';
      expect(databaseUrl()).not.toContain('sslmode');
    } finally {
      if (saved.d === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = saved.d;
      if (saved.p === undefined) delete process.env.POSTGRES_URL;
      else process.env.POSTGRES_URL = saved.p;
    }
  });
});
