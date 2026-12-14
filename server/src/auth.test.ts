import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { scryptSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'labpane-auth-'));
process.env.LABPANE_DATA = dir;
// An install from before accounts: one password in auth.json. It must become the owner's "admin" account.
const salt = Buffer.from('0123456789abcdef');
const hash = scryptSync('old single password', salt, 64, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
writeFileSync(path.join(dir, 'auth.json'), JSON.stringify({ algo: 'scrypt', salt: salt.toString('base64'), hash: hash.toString('base64'), N: 1 << 15, r: 8, p: 1, changedAt: '' }));
const auth = await import('./auth.js');
const store = await import('./db.js');

test('the old single password becomes the owner account "admin"', () => {
  const owner = auth.verifyLogin('admin', 'old single password');
  assert.ok(owner);
  assert.equal(owner.id, store.OWNER_ID);
  assert.equal(owner.role, 'admin');
  assert.equal(owner.owner, true);
  assert.equal(existsSync(path.join(dir, 'auth.json')), false);
  assert.equal(auth.verifyLogin('ADMIN', 'old single password')?.id, store.OWNER_ID, 'usernames are case-insensitive');
  assert.equal(auth.verifyLogin('admin', 'wrong'), undefined);
  assert.equal(auth.verifyLogin('nobody', 'old single password'), undefined);
});

test('accounts: create, validate, rename, reset password, delete', () => {
  assert.throws(() => auth.createUser('ana', 'short'), /10 characters/);
  assert.throws(() => auth.createUser('a b', 'long enough password'), /Usernames/);
  const ana = auth.createUser('ana', 'long enough password');
  assert.equal(ana.role, 'user');
  assert.equal(ana.owner, false);
  assert.throws(() => auth.createUser('Ana', 'another long password'), /taken/);
  auth.updateUser(ana.id, { displayName: 'Ana P.', username: 'ana.p' });
  assert.equal(auth.verifyLogin('ana.p', 'long enough password')?.displayName, 'Ana P.');
  assert.throws(() => auth.updateUser(store.OWNER_ID, { role: 'user' }), /stays an admin/);
  assert.throws(() => auth.deleteUser(store.OWNER_ID), /cannot be deleted/);
});

test('sessions belong to a user; a new password signs only that user out', () => {
  const ana = auth.findUser('ana.p')!;
  const tOwner = auth.createSession(store.OWNER_ID, 'ua');
  const tAna = auth.createSession(ana.id);
  assert.equal(auth.sessionUser(tOwner)?.id, store.OWNER_ID);
  assert.equal(auth.sessionUser(tAna)?.id, ana.id);
  assert.equal(auth.sessionUser(tAna + 'x'), undefined);
  auth.setPassword(ana.id, 'a brand new password');
  assert.equal(auth.sessionUser(tAna), undefined);
  assert.equal(auth.sessionUser(tOwner)?.id, store.OWNER_ID);
  auth.endSession(tOwner);
  assert.equal(auth.sessionUser(tOwner), undefined);
});

test('each account studies in its own database', () => {
  const ana = auth.findUser('ana.p')!;
  const mine = { id: 'owner-1' };
  store.runAsUser(store.OWNER_ID, () => store.createSession(mine.id, 'owner session', 'ccna'));
  const hers = { id: 'ana-1' };
  store.runAsUser(ana.id, () => store.createSession(hers.id, 'ana session', 'ccna'));
  assert.deepEqual(store.runAsUser(store.OWNER_ID, () => store.listSessions().map((s) => s.title)), ['owner session']);
  assert.deepEqual(store.runAsUser(ana.id, () => store.listSessions().map((s) => s.title)), ['ana session']);
  assert.equal(store.runAsUser(ana.id, () => store.getSession(mine.id)), undefined, "another account's session is not visible");
  assert.ok(store.runAsUser(ana.id, () => store.getSession(hers.id)));
  assert.equal(store.runAsUser(ana.id, () => store.isOwner()), false);
  assert.ok(existsSync(store.userDbPath(ana.id)));
  // accounts and logins stay in the system database only
  assert.throws(() => store.runAsUser(ana.id, () => store.db.prepare('SELECT 1 FROM users').get()));
  auth.deleteUser(ana.id);
  assert.equal(existsSync(store.userDbPath(ana.id)), false);
  assert.equal(auth.findUser('ana.p'), undefined);
});

test('five failures lock an address for the window', () => {
  const now = 1_000_000;
  for (let i = 0; i < 5; i++) auth.recordFailure('1.2.3.4', now + i);
  assert.ok(auth.loginBlockedFor('1.2.3.4', now + 10) > 0);
  assert.equal(auth.loginBlockedFor('5.6.7.8', now + 10), 0);
  assert.equal(auth.loginBlockedFor('1.2.3.4', now + 16 * 60_000), 0);
});

test('cookie parsing', () => {
  assert.equal(auth.readCookie('a=1; labpane_session=abc%2D; b=2'), 'abc-');
  assert.equal(auth.readCookie('x=1'), undefined);
});
