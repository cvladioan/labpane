// Accounts with username + password login and server-side sessions.
// - Passwords are stored only as scrypt hashes (users table in the system database).
// - Logging in sets an HttpOnly, SameSite=Strict cookie holding a random token; tokens are
//   stored hashed (SHA-256) in SQLite so they survive restarts, and expire after 30 days.
// - Failed logins are rate limited per client address.
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { sysDb as db, OWNER_ID, closeUserDb, userDbPath } from './db.js';

const dataDir = process.env.LABPANE_DATA ?? path.resolve('data');
const legacyAuthFile = path.join(dataDir, 'auth.json');
export const COOKIE = 'labpane_session';
export const SESSION_DAYS = 30;
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

db.exec(`CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  pw TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login TEXT
);
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  user_agent TEXT
)`);
if (!(db.prepare('PRAGMA table_info(auth_sessions)').all() as { name: string }[]).some((c) => c.name === 'user_id')) {
  db.exec(`ALTER TABLE auth_sessions ADD COLUMN user_id INTEGER NOT NULL DEFAULT ${OWNER_ID}`);
}

export type Role = 'admin' | 'user';
export interface User {
  id: number;
  username: string;
  displayName: string;
  role: Role;
  owner: boolean; // the account whose Claude subscription runs the tutor
  createdAt: string;
  lastLogin?: string;
}
interface PwRec { algo: 'scrypt'; salt: string; hash: string; N: number; r: number; p: number; changedAt: string }
interface Row { id: number; username: string; display_name: string | null; role: Role; pw: string; created_at: string; last_login: string | null }

const toUser = (r: Row): User => ({ id: r.id, username: r.username, displayName: r.display_name || r.username, role: r.role, owner: r.id === OWNER_ID, createdAt: r.created_at, lastLogin: r.last_login ?? undefined });

// One-time move from the single-password login: the old password becomes the owner's account "admin".
if (existsSync(legacyAuthFile) && !(db.prepare('SELECT 1 FROM users').get())) {
  db.prepare("INSERT INTO users (id, username, role, pw) VALUES (?, 'admin', 'admin', ?)").run(OWNER_ID, readFileSync(legacyAuthFile, 'utf8'));
  renameSync(legacyAuthFile, legacyAuthFile + '.migrated');
}

/** "off" only when explicitly disabled (local dev and tests). */
export const authDisabled = () => process.env.LABPANE_AUTH === 'off';

export const USERNAME = /^[a-z0-9][a-z0-9._-]{1,31}$/i;

export function hasUsers() {
  return !!db.prepare('SELECT 1 FROM users').get();
}

function hashPassword(password: string): string {
  if (password.length < 10) throw new Error('Use at least 10 characters.');
  const salt = randomBytes(16);
  const hash = scryptSync(password.normalize('NFKC'), salt, 64, SCRYPT);
  const rec: PwRec = { algo: 'scrypt', salt: salt.toString('base64'), hash: hash.toString('base64'), N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, changedAt: new Date().toISOString() };
  return JSON.stringify(rec);
}

function checkHash(stored: string, password: string): boolean {
  const rec = JSON.parse(stored) as PwRec;
  const want = Buffer.from(rec.hash, 'base64');
  const got = scryptSync(password.normalize('NFKC'), Buffer.from(rec.salt, 'base64'), want.length, { N: rec.N, r: rec.r, p: rec.p, maxmem: SCRYPT.maxmem });
  return timingSafeEqual(want, got);
}
// Spend the same time on unknown usernames, so a login does not reveal which names exist.
const DUMMY = hashPassword('not-a-real-password');

export function listUsers(): User[] {
  return (db.prepare('SELECT * FROM users ORDER BY id').all() as unknown as Row[]).map(toUser);
}
export function getUser(id: number): User | undefined {
  const r = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Row | undefined;
  return r && toUser(r);
}
export function findUser(username: string): User | undefined {
  const r = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim()) as Row | undefined;
  return r && toUser(r);
}

/** The first account is the owner and an admin. */
export function createUser(username: string, password: string, role: Role = 'user', displayName?: string): User {
  username = username.trim();
  if (!USERNAME.test(username)) throw new Error('Usernames are 2-32 letters, digits, dots, dashes or underscores.');
  if (findUser(username)) throw new Error('That username is taken.');
  const first = !hasUsers();
  const r = db
    .prepare('INSERT INTO users (id, username, display_name, role, pw) VALUES (?, ?, ?, ?, ?)')
    .run(first ? OWNER_ID : null, username, displayName?.trim() || null, first ? 'admin' : role, hashPassword(password));
  return getUser(Number(r.lastInsertRowid))!;
}

export function setPassword(userId: number, password: string) {
  db.prepare('UPDATE users SET pw = ? WHERE id = ?').run(hashPassword(password), userId);
  db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(userId); // a new password signs that user out everywhere
}

export function updateUser(id: number, ch: { username?: string; displayName?: string; role?: Role }) {
  const u = getUser(id);
  if (!u) throw new Error('No such user');
  if (ch.username !== undefined) {
    const name = ch.username.trim();
    if (!USERNAME.test(name)) throw new Error('Usernames are 2-32 letters, digits, dots, dashes or underscores.');
    const other = findUser(name);
    if (other && other.id !== id) throw new Error('That username is taken.');
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(name, id);
  }
  if (ch.displayName !== undefined) db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(ch.displayName.trim() || null, id);
  if (ch.role !== undefined) {
    if (id === OWNER_ID && ch.role !== 'admin') throw new Error('The owner account stays an admin.');
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(ch.role, id);
  }
  return getUser(id)!;
}

/** Delete an account and all its study data. The owner account cannot be deleted. */
export function deleteUser(id: number) {
  if (id === OWNER_ID) throw new Error('The owner account cannot be deleted.');
  db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  closeUserDb(id);
  for (const suffix of ['', '-wal', '-shm']) rmSync(userDbPath(id) + suffix, { force: true });
}

/** The user for a username and password, or undefined. */
export function verifyLogin(username: string, password: string): User | undefined {
  const r = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim()) as Row | undefined;
  const ok = checkHash(r?.pw ?? DUMMY, password);
  return r && ok ? toUser(r) : undefined;
}
export function verifyUserPassword(userId: number, password: string): boolean {
  const r = db.prepare('SELECT pw FROM users WHERE id = ?').get(userId) as { pw: string } | undefined;
  return !!r && checkHash(r.pw, password);
}

const sha = (t: string) => createHash('sha256').update(t).digest('hex');

export function createSession(userId: number, userAgent?: string) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
  db.prepare('INSERT INTO auth_sessions (token_hash, expires_at, user_agent, user_id) VALUES (?, ?, ?, ?)').run(sha(token), expires, (userAgent ?? '').slice(0, 200), userId);
  db.prepare('DELETE FROM auth_sessions WHERE expires_at < ?').run(new Date().toISOString());
  db.prepare("UPDATE users SET last_login = datetime('now') WHERE id = ?").run(userId);
  return token;
}

/** The signed-in user for a session cookie, or undefined. */
export function sessionUser(token: string | undefined): User | undefined {
  if (!token || token.length > 100) return undefined;
  const row = db.prepare('SELECT expires_at, user_id FROM auth_sessions WHERE token_hash = ?').get(sha(token)) as { expires_at: string; user_id: number } | undefined;
  if (!row || row.expires_at <= new Date().toISOString()) return undefined;
  return getUser(row.user_id);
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
