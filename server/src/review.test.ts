import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.LABPANE_DATA = mkdtempSync(path.join(tmpdir(), 'labpane-test-'));
const store = await import('./db.js');

const day = 86_400_000;
const now = new Date('2027-01-01T08:00:00Z');

test('a right answer schedules the next review at least a day out', () => {
  store.upsertConcept({ id: 'arp', track: 'ccna', name: 'ARP', status: 'shaky', prereqs: [], kind: 'procedure' });
  const c = store.gradeRecall('arp', 'good', now)!;
  assert.ok(new Date(c.due!).getTime() - now.getTime() >= day * 0.9, `due ${c.due}`);
  assert.equal(c.attempts, 1);
  assert.equal(c.correct, 1);
});

test('intervals grow with repeated good answers and shrink after a lapse', () => {
  store.upsertConcept({ id: 'stp', track: 'ccna', name: 'STP', status: 'shaky', prereqs: [], kind: 'model' });
  let t = now;
  const gaps: number[] = [];
  for (let i = 0; i < 4; i++) {
    const c = store.gradeRecall('stp', 'good', t)!;
    const due = new Date(c.due!);
    gaps.push(due.getTime() - t.getTime());
    t = due;
  }
  for (let i = 1; i < gaps.length; i++) assert.ok(gaps[i] > gaps[i - 1], `gaps ${gaps.map((g) => g / day)}`);
  const lapse = store.gradeRecall('stp', 'again', t)!;
  assert.ok(new Date(lapse.due!).getTime() - t.getTime() < gaps[gaps.length - 1]);
  assert.equal(lapse.correct, 4);
  assert.equal(lapse.attempts, 5);
});

test('due list only holds concepts whose review date has passed', () => {
  const later = new Date(now.getTime() + 400 * day);
  assert.deepEqual(store.dueConcepts('ccna', now).map((c) => c.id), []);
  assert.deepEqual(store.dueConcepts('ccna', later).map((c) => c.id).sort(), ['arp', 'stp']);
});
