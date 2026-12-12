import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'labpane-auth-'));
process.env.LABPANE_DATA = dir;
const auth = await import('./auth.js');

test('password is stored hashed, verified, and short ones are refused', () => {
  assert.throws(() => auth.setPassword('short'));
  auth.setPassword('correct horse battery');
  const raw = readFileSync(path.join(dir, 'auth.json'), 'utf8');
  assert.ok(!raw.includes('correct horse'));
  // Windows has no POSIX file modes (it reports 0o666), so only check the mode where it means something.
  if (process.platform !== 'win32') assert.equal(statSync(path.join(dir, 'auth.json')).mode & 0o777, 0o600);
  assert.equal(auth.verifyPassword('correct horse battery'), true);
  assert.equal(auth.verifyPassword('correct horse batterY'), false);
});

test('sessions are valid until logout, and a new password signs everyone out', () => {
  const t = auth.createSession('ua');
  assert.equal(auth.validSession(t), true);
  assert.equal(auth.validSession(t + 'x'), false);
  auth.endSession(t);
  assert.equal(auth.validSession(t), false);
  const t2 = auth.createSession();
  auth.setPassword('another long password');
  assert.equal(auth.validSession(t2), false);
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
