import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLab, execForCheck, simDefs } from './sim/labs.js';
import { execLine, newSession } from './sim/cli.js';
import { explainFailure, configTips, regexTokens } from './practice/labfeedback.js';
import { loadCourse } from './practice/course.js';

test('regex tokens', () => {
  assert.deepEqual(regexTokens('^10\\s+SALES\\s+active'), ['10', 'SALES', 'active']);
  assert.deepEqual(regexTokens('Gi0/1\\s+(on|trunking)'), ['Gi0/1', 'on', 'trunking'].filter((t) => t !== 'trunking' || true).slice(0, 3));
});

test('failed checks say what the device shows; passes give config tips', () => {
  const course = loadCourse('ccna')!;
  const m = course.chapters.flatMap((c) => c.modules).find((x) => x.id === 'ch04-access')!;
  const it = m.items.find((i) => i.type === 'lab' && /SALES/.test(i.prompt))!;
  const def = simDefs().get(it.lab ?? m.lab!)!;
  const st = buildLab(def);
  const sw = it.checks![0].node;
  const s = newSession(sw, 'user');
  for (const l of ['enable', 'configure terminal', 'vlan 10', 'name Sales', 'end']) execLine(st, s, l);
  const c = it.checks!.find((x) => /SALES/.test(x.expect))!;
  const out = execForCheck(st, c.node, c.command).out;
  assert.ok(!new RegExp(c.expect, 'm').test(out));
  const c20 = it.checks!.find((x) => /HR/.test(x.expect));
  const why = explainFailure(c, out);
  if (process.env.SHOW) console.log(why, '|', c20 && explainFailure(c20, out));
  assert.match(why, /case/i, why);
  if (c20) assert.match(explainFailure(c20, out), /Nothing about|lacks|Closest/, explainFailure(c20, out));
  assert.match(explainFailure({ ...c, command: 'show vlan brif' }, '% Invalid input detected at ^ marker.'), /did not accept/);
  assert.match(explainFailure({ ...c, absent: true, expect: 'default' }, out), /should be gone/);
  const run = execForCheck(st, sw, 'show running-config').out;
  const tips = configTips(sw, 'interface Fa0/1\n switchport access vlan 10\n!\nline vty 0 4\n transport input telnet\n!\nenable password cisco\n');
  assert.equal(tips.length, 3);
  assert.ok(Array.isArray(configTips(sw, run)));
});
