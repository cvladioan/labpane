// Single-user password login with server-side sessions.
// - The password is stored only as a scrypt hash (in the data volume, auth.json).
// - Logging in sets an HttpOnly, SameSite=Strict cookie holding a random token; tokens are
//   stored hashed (SHA-256) in SQLite so they survive restarts, and expire after 30 days.
// - Failed logins are rate limited per client address.
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import path from 'node:path';
import { db } from './db.js';

const dataDir = process.env.LABPANE_DATA ?? path.resolve('data');
const authFile = path.join(dataDir, 'auth.json');
export const COOKIE = 'labpane_session';
export const SESSION_DAYS = 30;
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

db.exec(`CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  user_agent TEXT
)`);

interface AuthFile { algo: 'scrypt'; salt: string; hash: string; N: number; r: number; p: number; changedAt: string }

/** "off" only when explicitly disabled (local dev and tests). */
export const authDisabled = () => process.env.LABPANE_AUTH === 'off';

export function hasPassword() {
  return existsSync(authFile);
}

export function setPassword(password: string) {
  if (password.length < 10) throw new Error('Use at least 10 characters.');
  const salt = randomBytes(16);
  const hash = scryptSync(password.normalize('NFKC'), salt, 64, SCRYPT);
  const rec: AuthFile = { algo: 'scrypt', salt: salt.toString('base64'), hash: hash.toString('base64'), ...{ N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }, changedAt: new Date().toISOString() };
  const tmp = authFile + '.tmp';
  writeFileSync(tmp, JSON.stringify(rec), { mode: 0o600 });
  renameSync(tmp, authFile);
  db.exec('DELETE FROM auth_sessions'); // a new password signs everyone out
}

export function verifyPassword(password: string): boolean {
  if (!hasPassword()) return false;
  const rec = JSON.parse(readFileSync(authFile, 'utf8')) as AuthFile;
  const want = Buffer.from(rec.hash, 'base64');
  const got = scryptSync(password.normalize('NFKC'), Buffer.from(rec.salt, 'base64'), want.length, { N: rec.N, r: rec.r, p: rec.p, maxmem: SCRYPT.maxmem });
  return timingSafeEqual(want, got);
}

const sha = (t: string) => createHash('sha256').update(t).digest('hex');

export function createSession(userAgent?: string) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
  db.prepare('INSERT INTO auth_sessions (token_hash, expires_at, user_agent) VALUES (?, ?, ?)').run(sha(token), expires, (userAgent ?? '').slice(0, 200));
  db.prepare("DELETE FROM auth_sessions WHERE expires_at < ?").run(new Date().toISOString());
  return token;
}

export function validSession(token: string | undefined): boolean {
  if (!token || token.length > 100) return false;
  const row = db.prepare('SELECT expires_at FROM auth_sessions WHERE token_hash = ?').get(sha(token)) as { expires_at: string } | undefined;
  return !!row && row.expires_at > new Date().toISOString();
}

export function endSession(token: string | undefined) {
  if (token) db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(sha(token));
}

export function readCookie(header: string | undefined, name = COOKIE): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

export function sessionCookie(token: string, secure: boolean) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;

// Login throttling: per client address, 5 failures per 15 minutes, then locked until the window passes.
const WINDOW = 15 * 60_000;
const MAX_FAILS = 5;
const fails = new Map<string, number[]>();

export function loginBlockedFor(ip: string, now = Date.now()): number {
  const list = (fails.get(ip) ?? []).filter((t) => now - t < WINDOW);
  fails.set(ip, list);
  return list.length >= MAX_FAILS ? Math.ceil((list[0] + WINDOW - now) / 1000) : 0;
}
export function recordFailure(ip: string, now = Date.now()) {
  const list = (fails.get(ip) ?? []).filter((t) => now - t < WINDOW);
  list.push(now);
  fails.set(ip, list);
}
export function clearFailures(ip: string) {
  fails.delete(ip);
}
