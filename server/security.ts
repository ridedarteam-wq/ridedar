/**
 * Password hashing, session tokens, cookies and rate limiting.
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { PasswordHasher } from '../src/services/rules';
import type { Portal } from '../src/types';

/* ------------------------------------------------------------------ */
/* Passwords: scrypt (memory-hard KDF) with a random per-password salt  */
/* ------------------------------------------------------------------ */

const SCRYPT = { N: 16384, r: 8, p: 1 };
const KEY_LEN = 64;

export const scryptHasher: PasswordHasher = {
  hash(password) {
    const salt = randomBytes(16);
    const key = scryptSync(password.normalize('NFKC'), salt, KEY_LEN, SCRYPT);
    return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
  },
  verify(password, stored) {
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const [, n, r, p, saltB64, keyB64] = parts;
    const expected = Buffer.from(keyB64, 'base64');
    const actual = scryptSync(password.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  },
};

/* ------------------------------------------------------------------ */
/* Sessions                                                             */
/* ------------------------------------------------------------------ */

/** 256-bit random session token. Only its SHA-256 hash is stored in the database. */
export const newSessionToken = () => randomBytes(32).toString('base64url');
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Separate cookie per portal, scoped to that portal's API path, so the sessions never mix. */
export const COOKIE_NAME: Record<Portal, string> = { commuter: 'rd_commuter', driver: 'rd_driver', admin: 'rd_admin' };
export const COOKIE_PATH: Record<Portal, string> = { commuter: '/api/commuter', driver: '/api/driver', admin: '/api/admin' };

/** Absolute session lifetime per portal. Staff sessions are short. */
export const SESSION_TTL_MS: Record<Portal, number> = {
  commuter: 14 * 24 * 3600_000,
  driver: 14 * 3600_000,
  admin: 8 * 3600_000,
};
/** Sessions also end after this much inactivity. */
export const SESSION_IDLE_MS: Record<Portal, number> = {
  commuter: 7 * 24 * 3600_000,
  driver: 4 * 3600_000,
  admin: 60 * 60_000,
};

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (k) out[k] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function sessionCookie(portal: Portal, token: string, secure: boolean): string {
  const maxAge = Math.floor(SESSION_TTL_MS[portal] / 1000);
  return `${COOKIE_NAME[portal]}=${token}; Path=${COOKIE_PATH[portal]}; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}

export function clearedCookie(portal: Portal, secure: boolean): string {
  return `${COOKIE_NAME[portal]}=; Path=${COOKIE_PATH[portal]}; Max-Age=0; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}

/* ------------------------------------------------------------------ */
/* Rate limiting (in memory, sliding window)                            */
/* ------------------------------------------------------------------ */

export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Returns seconds to wait (0 = allowed) without recording a hit. */
  retryAfter(key: string, now = Date.now()): number {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    this.hits.set(key, list);
    if (list.length < this.limit) return 0;
    return Math.max(1, Math.ceil((list[0] + this.windowMs - now) / 1000));
  }

  hit(key: string, now = Date.now()) {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    list.push(now);
    this.hits.set(key, list);
  }

  /** Records a hit and returns seconds to wait if the limit is now exceeded. */
  consume(key: string, now = Date.now()): number {
    const wait = this.retryAfter(key, now);
    if (wait) return wait;
    this.hit(key, now);
    return 0;
  }

  reset(key: string) {
    this.hits.delete(key);
  }

  sweep(now = Date.now()) {
    for (const [k, list] of this.hits) if (!list.some((t) => now - t < this.windowMs)) this.hits.delete(k);
  }
}
