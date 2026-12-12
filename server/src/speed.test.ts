import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.LABPANE_DATA = mkdtempSync(path.join(tmpdir(), 'labpane-speed-'));
const { SPEED_KINDS, speedBatch, speedCheck, speedResult, speedBest } = await import('./practice/speed.js');

const toInt = (ip: string) => ip.split('.').reduce((a, o) => ((a << 8) | Number(o)) >>> 0, 0);

test('speed drills: answers are right over many seeds', () => {
  for (const kind of Object.keys(SPEED_KINDS)) {
    for (let seed = 1; seed < 150; seed++) {
      const items = speedBatch(kind, seed);
      assert.equal(items.length, 20);
      for (const { i, prompt } of items) {
        const exp = speedCheck(kind, seed, i, '').expected;
        assert.ok(speedCheck(kind, seed, i, exp).correct, `${kind} ${prompt}`);
        if (kind === 'subnet-math') {
          const [, ip, p] = prompt.match(/\*\*([\d.]+)\/(\d+)\*\*/)!;
          const mask = (0xffffffff << (32 - Number(p))) >>> 0;
          const net = (toInt(ip) & mask) >>> 0, bc = (net | ~mask) >>> 0, e = toInt(exp);
          assert.ok(e >= net && e <= bc && (e === net || e === bc || e === net + 1 || e === bc - 1), prompt);
        }
      }
    }
  }
});

test('speed drills: known answers, abbreviations and a stored run', () => {
  // find specific prompts and check them by hand
  const all = Array.from({ length: 40 }, (_, s) => speedBatch('mask-prefix', s).map((x) => ({ s, ...x }))).flat();
  const m = all.find((x) => x.prompt.includes('255.255.255.224'));
  if (m) assert.equal(speedCheck('mask-prefix', m.s, m.i, '/27').correct, true);
  const w = speedBatch('wildcard', 3)[0];
  const exp = speedCheck('wildcard', 3, 0, '').expected;
  const mask = w.prompt.match(/\*\*([\d.]+)\*\*/)![1];
  assert.equal(mask.split('.').map((o, k) => 255 - Number(o)).join('.'), exp);
  assert.equal(speedCheck('ipv6-compress', 5, 0, speedCheck('ipv6-compress', 5, 0, '').expected.toUpperCase()).correct, true);
  // a full run: 19 right, 1 wrong -> stored, no best yet
  const answers = speedBatch('hosts', 9).map(({ i }) => speedCheck('hosts', 9, i, '').expected);
  answers[4] = '1';
  const r = speedResult('hosts', 9, answers, 80);
  assert.equal(r.correct, 19);
  assert.equal(speedBest('hosts'), null);
  answers[4] = speedCheck('hosts', 9, 4, '').expected;
  assert.equal(speedResult('hosts', 9, answers, 70).newBest, true);
  assert.equal(speedBest('hosts'), 70);
});
