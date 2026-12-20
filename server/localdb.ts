// Local and test database: real Postgres (PGlite, WASM) served over the Postgres wire protocol, so
// the server code talks to it exactly as it talks to Supabase. Data lives in .local/pglite unless a
// directory (or memory) is given. Never used in production.
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { mkdirSync } from 'node:fs';

export interface LocalDb {
  url: string;
  stop(): Promise<void>;
}

export async function startLocalDb(opts: { dataDir?: string | null; port?: number } = {}): Promise<LocalDb> {
  const dir = opts.dataDir === null ? undefined : (opts.dataDir ?? '.local/pglite');
  // PGlite creates only the last folder of the path; a first run has no .local yet.
  if (dir) mkdirSync(dir, { recursive: true });
  const db = await PGlite.create(dir, { extensions: { pg_trgm } });
  // One connection: PGlite has a single session, so concurrent clients would share transactions.
  const server = new PGLiteSocketServer({ db, port: opts.port ?? 54329, host: '127.0.0.1', maxConnections: 1 });
  await server.start();
  const port = opts.port ?? 54329;
  return {
    url: `postgres://postgres:postgres@127.0.0.1:${port}/postgres`,
    async stop() {
      await server.stop();
      await db.close();
    },
  };
}
