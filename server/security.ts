// Secrets, sessions and limits. Tokens are random 256-bit values; only SHA-256 hashes (sessions)
// or scrypt verifiers (passwords, recovery codes) are stored. Nothing here is ever logged.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Tx } from './db.ts';
import { PUBLIC_ID_ALPHABET } from '../src/lib/communityTypes.ts';

const scrypt = promisify(scryptCb) as (pw: string, salt: string, len: number, opts: object) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const sha256 = (s: string | Uint8Array) => createHash('sha256').update(s).digest();
export const sha256Hex = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');
export const token = () => randomBytes(32).toString('base64url');

export function publicId(len = 10) {
  const b = randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += PUBLIC_ID_ALPHABET[b[i] % PUBLIC_ID_ALPHABET.length];
  return s;
}

/** Recovery codes: 20 characters in 4 groups, about 115 bits. */
export function recoveryCode() {
  const raw = publicId(20);
  return raw.match(/.{5}/g)!.join('-');
}

export async function makeVerifier(secret: string) {
  const salt = randomBytes(16).toString('base64url');
  const v = await scrypt(secret.normalize('NFKC'), salt, 32, SCRYPT);
  return { salt, verifier: v.toString('base64url') };
}

export async function checkVerifier(secret: string, salt: string, verifier: string) {
  const v = await scrypt(secret.normalize('NFKC'), salt, 32, SCRYPT);
  const want = Buffer.from(verifier, 'base64url');
  return want.length === v.length && timingSafeEqual(v, want);
}

/** Passwords: "scrypt$salt$verifier". */
export async function hashPassword(pw: string) {
  const { salt, verifier } = await makeVerifier(pw);
  return `scrypt$${salt}$${verifier}`;
}
export async function checkPassword(pw: string, stored: string) {
  const [kind, salt, verifier] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !verifier) return false;
  return checkVerifier(pw, salt, verifier);
}

// ───────────── cookies ─────────────
export const GUEST_COOKIE = 'radda_guest';
export const ADMIN_COOKIE = 'radda_admin';

export function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get('cookie') ?? '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function cookie(req: Request, name: string, value: string, maxAgeS: number) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAgeS}${secure}`;
}

// ───────────── actors and limits ─────────────
/** A daily-rotating, salted hash of the client address: used for limits and de-duplication only. */
// RATE_SALT, or one derived from the server-only storage key, so no default salt runs in production.
let salt: string | null = null;
const rateSalt = () => (salt ??= process.env.RATE_SALT || (process.env.SUPABASE_SERVICE_ROLE_KEY ? sha256Hex(`radda-rate|${process.env.SUPABASE_SERVICE_ROLE_KEY}`) : 'radda-dev-salt'));

export function actorHash(req: Request, extra = '') {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'local';
  const day = new Date().toISOString().slice(0, 10);
  return sha256Hex(`${rateSalt()}|${day}|${ip}|${extra}`).slice(0, 32);
}

export const limit = (name: string, fallback: number) => {
  const v = Number(process.env[`LIMIT_${name}`]);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
};

/**
 * Fixed-window limit stored in Postgres (works across serverless instances). Returns false when
 * `max` events already happened for `key` within `windowS`.
 */
export async function allow(t: Tx, key: string, max: number, windowS: number): Promise<boolean> {
  const k = sha256Hex(key).slice(0, 40);
  const [{ n }] = await t<{ n: number }[]>`select count(*)::int as n from radda.rate where key = ${k} and at > now() - make_interval(secs => ${windowS})`;
  if (n >= max) return false;
  await t`insert into radda.rate (key) values (${k})`;
  return true;
}
