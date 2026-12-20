// Database access for the community functions. Every request runs in a transaction as the
// restricted role `radda_api`, with the identity the server has verified; row-level security in
// server/migrations decides what that identity may read or change.
import postgres from 'postgres';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;

let client: Sql | null = null;
let clientUrl = '';

/**
 * The Postgres connection: DATABASE_URL, or POSTGRES_URL as added by the Supabase integration on
 * Vercel (transaction pooler). Only `sslmode` is kept from the query string (provider hints such
 * as `supa=…` are not Postgres parameters); remote hosts always use TLS.
 */
export function databaseUrl(): string | null {
  const raw = process.env.DATABASE_URL || process.env.POSTGRES_URL || null;
  if (!raw) return null;
  try {
    const u = new URL(raw);
    const mode = u.searchParams.get('sslmode');
    u.search = '';
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if (mode) u.searchParams.set('sslmode', mode);
    else if (!local) u.searchParams.set('sslmode', 'require');
    return u.toString();
  } catch {
    return raw;
  }
}

export function db(): Sql {
  const url = databaseUrl();
  if (!url) throw Object.assign(new Error('community database not configured'), { code: 'unavailable' });
  if (!client || clientUrl !== url) {
    clientUrl = url;
    client = postgres(url, {
      // Works with poolers in transaction mode (Supabase port 6543): no prepared statements.
      prepare: false,
      max: Number(process.env.DATABASE_POOL_MAX ?? 3),
      idle_timeout: 20,
      connect_timeout: 10,
      onnotice: () => {},
      // Never log query parameters (they may contain tokens or text people wrote).
      debug: false,
    });
  }
  return client;
}

export interface Identity {
  guest: string | null;
  admin: string | null;
}

/** Run `fn` as radda_api with the verified identity. */
export function asApi<T>(who: Identity, fn: (t: Tx) => Promise<T>): Promise<T> {
  return db().begin(async (t) => {
    await t`select set_config('radda.guest', ${who.guest ?? ''}, true), set_config('radda.admin', ${who.admin ?? ''}, true)`;
    await t.unsafe('set local role radda_api');
    return fn(t);
  }) as Promise<T>;
}

/** Owner-level access for maintenance only (migrations, cleanup job, admin CLI). */
export function asOwner<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
  return db().begin(fn) as Promise<T>;
}

export interface Migration {
  name: string;
  sql: string;
}

/** The SQL files in server/migrations (the hosted function gets them embedded at build time). */
export function readMigrations(dir = resolve(process.cwd(), 'server/migrations')): Migration[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readFileSync(resolve(dir, name), 'utf8') }));
}

/**
 * Applies the migrations not applied yet, in order, in one transaction under an advisory lock, so
 * concurrent cold starts cannot apply one twice. Forward-only and non-destructive.
 */
export async function migrate(list: Migration[] = readMigrations()): Promise<string[]> {
  const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name));
  return db().begin(async (t) => {
    await t`select pg_advisory_xact_lock(7271720)`;
    await t`create schema if not exists radda`;
    await t`create table if not exists radda.migrations (name text primary key, applied_at timestamptz not null default now())`;
    const done = new Set((await t<{ name: string }[]>`select name from radda.migrations`).map((r) => r.name));
    const applied: string[] = [];
    for (const m of sorted) {
      if (done.has(m.name)) continue;
      await t.unsafe(m.sql);
      await t`insert into radda.migrations (name) values (${m.name})`;
      applied.push(m.name);
    }
    return applied;
  }) as Promise<string[]>;
}

export async function closeDb() {
  if (client) await client.end({ timeout: 2 });
  client = null;
}
