import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.LABPANE_DATA = mkdtempSync(path.join(tmpdir(), 'lp-prog-'));
const { db } = await import('./db.js');
const { moduleProgress } = await import('./practice/progress.js');
const { searchCourse } = await import('./practice/search.js');
const { findModule } = await import('./practice/course.js');

test('module progress: ladder, weak items, labs and 14 days', () => {
  const empty = moduleProgress('ccna', 'ch04-access')!;
  assert.equal(empty.stats.attempts, 0);
  assert.equal(empty.next.action, 'read');
  assert.ok(empty.labs.total > 0);
  assert.equal(empty.days.length, 14);
  const ins = db.prepare('INSERT INTO practice_attempts (track, module, item_id, correct) VALUES (?, ?, ?, ?)');
  const m = findModule('ccna', 'ch04-access')!.module;
  const real = m.items.filter((i: any) => i.type !== 'lab').slice(0, 3).map((i: any) => i.id);
  const lab = m.items.find((i: any) => i.type === 'lab').id;
  for (const id of real) ins.run('ccna', m.id, id, 0);
  ins.run('ccna', m.id, real[0], 1);
  ins.run('ccna', m.id, lab, 1);
  const p = moduleProgress('ccna', 'ch04-access')!;
  assert.equal(p.stats.attempts, 5);
  assert.equal(p.labs.done, 1);
  assert.deepEqual(p.weak.map((w) => w.id).slice(0, 2).sort(), [real[1], real[2]].sort());
  assert.ok(!p.weak.find((w) => w.id === real[0])); // wrong once, then right: fixed, not listed
  assert.equal(p.days[13].attempts, 5);
  assert.equal(p.activeDays, 1);
  assert.ok(p.types.lab && p.types.lab.correct === 1);
});

test('search finds lab tasks and points at the task', () => {
  const hits = searchCourse('ccna', 'ansible');
  const lab = hits.find((h) => h.where === 'lab');
  assert.ok(lab && lab.item && lab.lab, 'a lab task hit');
  assert.equal(lab!.module, 'ch11-data');
  assert.ok(hits.filter((h) => h.where === 'lab').length <= 4);
  assert.equal(searchCourse('ccna', 'netmiko')[0].item, 'ch11-data/py3');
});
