// Community maintenance from the command line (runs the TypeScript server modules directly; Node 22.18+).
//
//   node scripts/community.mjs migrate                 apply server/migrations to DATABASE_URL
//   node scripts/community.mjs admin <username>        create a moderator or set a new password
//   node scripts/community.mjs admin <username> --disable
//   node scripts/community.mjs cleanup                 run the cleanup job once
//
//   add --env <file> to read settings from that file first (e.g. one made by `vercel env pull`).
//
// Settings come from the environment or .env.local. DATABASE_URL or POSTGRES_URL (Supabase on Vercel). With RADDA_LOCAL_DB and no DATABASE_URL, the
// local PGlite database is opened (stop `npm run dev` first: one process at a time).
// The password is read from the terminal without echo, or from RADDA_ADMIN_PASSWORD (for scripts);
// it is never printed or logged.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

const envAt = process.argv.indexOf('--env');
const envFile = envAt > 0 ? process.argv.splice(envAt, 2)[1] : null;
if (envFile && !existsSync(envFile)) {
  console.error(`settings file not found: ${envFile}`);
  process.exit(1);
}
for (const file of [envFile, '.env.local', '.env'].filter(Boolean)) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const [cmd, ...args] = process.argv.slice(2);
const db = await import('../server/db.ts');
let local = null;
if (!db.databaseUrl() && process.env.RADDA_LOCAL_DB && process.env.RADDA_LOCAL_DB !== 'memory') {
  const { startLocalDb } = await import('../server/localdb.ts');
  local = await startLocalDb({ dataDir: process.env.RADDA_LOCAL_DB, port: Number(process.env.RADDA_LOCAL_DB_PORT ?? 54329) });
  process.env.DATABASE_URL = local.url;
  process.env.DATABASE_POOL_MAX = '1';
  process.env.STORAGE_DIR ??= resolve(process.env.RADDA_LOCAL_DB, '..', 'storage');
}
if (!db.databaseUrl()) {
  console.error('DATABASE_URL (or POSTGRES_URL) is not set (or RADDA_LOCAL_DB for the local database). See .env.example.');
  process.exit(1);
}

function askHidden(question) {
  return new Promise((done) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => rl.output.write(s.startsWith(question) ? s : '');
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      done(answer);
    });
  });
}

try {
  const applied = await db.migrate();
  if (applied.length) console.log('migrations applied:', applied.join(', '));
  if (cmd === 'migrate') {
    if (!applied.length) console.log('database is up to date');
  } else if (cmd === 'admin') {
    const username = (args[0] ?? '').toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new Error('usage: community.mjs admin <username> [--disable]');
    if (args.includes('--disable')) {
      await db.asOwner((t) => t`update radda.admins set disabled = true where username = ${username}`);
      await db.asOwner((t) => t`delete from radda.admin_sessions where admin_id in (select id from radda.admins where username = ${username})`);
      console.log(`moderator ${username} disabled and signed out`);
    } else {
      const password = process.env.RADDA_ADMIN_PASSWORD ?? (await askHidden('Password (at least 12 characters): '));
      if (password.length < 12) throw new Error('password must be at least 12 characters');
      const { hashPassword } = await import('../server/security.ts');
      const hash = await hashPassword(password);
      await db.asOwner(
        (t) => t`insert into radda.admins (username, password_hash) values (${username}, ${hash})
                 on conflict (username) do update set password_hash = excluded.password_hash, disabled = false`,
      );
      // A new password signs out every existing session of that moderator.
      await db.asOwner((t) => t`delete from radda.admin_sessions where admin_id in (select id from radda.admins where username = ${username})`);
      console.log(`moderator ${username} is ready — sign in at /admin/community/`);
    }
  } else if (cmd === 'cleanup') {
    const { cleanup } = await import('../server/api.ts');
    console.log(await cleanup());
  } else if (cmd !== undefined) {
    throw new Error(`unknown command ${cmd}`);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await db.closeDb();
  await local?.stop();
}
