// Every incident: well formed, its lab builds, the fault really breaks at least one check, the base lab
// passes every check (the fault is what breaks it), and the model fix makes every check pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.LABPANE_DATA ??= mkdtempSync(path.join(tmpdir(), 'lp-inc-'));
const { incidentDefs, simDeploy, simType, simExec, simDefs } = await import('./sim/labs.js');
const { loadCourse } = await import('./practice/course.js');

const run = (lab: string, c: { node: string; command: string; expect: string; absent?: boolean }) => {
  const r = simExec(lab, c.node, c.command);
  const hit = new RegExp(c.expect, 'm').test(r.output ?? '');
  return !r.error && (c.absent ? !hit : hit);
};

const only = process.env.INCIDENT ? new Set(process.env.INCIDENT.split(',')) : undefined;
const modules = new Set((loadCourse('ccna')?.chapters ?? []).flatMap((c) => c.modules.map((m) => m.id)));

for (const inc of incidentDefs().values()) {
  if (inc.lab === 'cka-cluster') continue; // real-cluster incidents: helper/cka_selftest.py
  if (only && !only.has(inc.id) && !only.has(inc.module)) continue;
  test(`incident ${inc.module}/${inc.id}: fault breaks it, the fix repairs it`, () => {
    assert.ok(modules.has(inc.module), `unknown module ${inc.module}`);
    assert.ok(['easy', 'medium', 'hard'].includes(inc.level), 'level');
    assert.ok(inc.minutes >= 5 && inc.minutes <= 45, 'minutes');
    assert.ok(inc.ticket?.length > 80, 'ticket too short');
    assert.equal(inc.hints?.length, 3, 'exactly 3 hints, vaguest first');
    // An unquoted ": " or ", " in YAML turns a hint into a mapping or splits a check label.
    for (const h of inc.hints) assert.equal(typeof h, 'string', `hint is not plain text: ${JSON.stringify(h)}`);
    for (const c of inc.checks) {
      const extra = Object.keys(c).filter((k) => !['node', 'command', 'expect', 'absent', 'label'].includes(k));
      assert.deepEqual(extra, [], `check "${c.label}" has stray keys (quote the label)`);
      assert.equal(typeof c.label, 'string', 'check label');
    }
    assert.ok(inc.cause?.length > 40 && inc.find?.length > 40, 'cause and find');
    assert.ok(inc.checks?.length >= 2, 'at least 2 checks');
    assert.ok(Object.keys(inc.solution ?? {}).length, 'solution');
    const lab = `inc-${inc.id}`;
    assert.ok(simDefs().has(lab));
    if (inc.start) assert.ok(simDefs().get(lab)!.devices[inc.start], 'start device');
    // The base lab must already pass (unless the incident changes hosts, which the base lab cannot show).
    if (!inc.hosts && inc.baseCheck !== false) {
      const base = simDeploy(inc.lab);
      assert.ok(base.ok, base.error);
      for (const c of inc.checks) assert.ok(run(inc.lab, c), `base lab ${inc.lab} fails "${c.label}": the check itself is wrong`);
    }
    const d = simDeploy(lab);
    assert.ok(d.ok, d.error);
    const before = inc.checks.map((c) => run(lab, c));
    assert.ok(before.some((x) => !x), 'the fault breaks nothing: every check passes before the fix');
    for (const [node, lines] of Object.entries(inc.solution)) {
      const r = simType(lab, node, lines);
      assert.ok(!('error' in r), r.error);
      assert.ok(!/^% (Invalid|Incomplete|Ambiguous)/m.test(r.out!), `solution line rejected on ${node}: ${r.out}`);
    }
    inc.checks.forEach((c) => assert.ok(run(lab, c), `after the fix, "${c.label}" still fails`));
  });
}
