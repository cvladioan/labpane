import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.LABPANE_DATA = mkdtempSync(path.join(tmpdir(), 'labpane-daily-'));
const { db } = await import('./db.js');
const { loadCourse } = await import('./practice/course.js');
const { buildDaily, dueCount, interleave } = await import('./practice/daily.js');
const { loadDrills } = await import('./practice/buildit.js');

const DAY = 86_400_000;
const NOW = Date.parse('2026-06-10T12:00:00Z');
const iso = (t: number) => new Date(t).toISOString();
const add = (module: string, item: string, correct: boolean, at: number) =>
  db.prepare('INSERT INTO practice_attempts (track, module, item_id, answer, correct, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('ccna', module, item, 'x', correct ? 1 : 0, iso(at));

const modules = loadCourse('ccna')!.chapters.flatMap((c) => c.modules);
const asked = modules.filter((m) => m.items.filter((i) => i.type !== 'lab').length >= 6);
const [m1, m2, m3] = asked;
const q = (m: (typeof modules)[number], n: number) => m.items.filter((i) => i.type !== 'lab')[n].id;
const ids = (d: ReturnType<typeof buildDaily>) => d.entries.map((e) => (e.kind === 'item' ? e.item.id : e.drillId));

beforeEach(() => {
  db.exec('DELETE FROM practice_attempts; DELETE FROM buildit_attempts;');
});

test('nothing studied: empty session', () => {
  const d = buildDaily('ccna', NOW);
  assert.equal(d.nothingStudied, true);
  assert.equal(d.entries.length, 0);
  assert.equal(dueCount('ccna', NOW), 0);
});

test('due by streak and interval; wrong answers retry after 10 minutes', () => {
  add(m1.id, q(m1, 0), true, NOW - 2 * DAY); // streak 1 -> 1 day: due
  add(m1.id, q(m1, 1), true, NOW - 3 * DAY);
  add(m1.id, q(m1, 1), true, NOW - 2 * DAY); // streak 2 -> 3 days: not due
  add(m1.id, q(m1, 2), false, NOW - DAY); // wrong: due
  for (const t of [9, 8, 7]) add(m1.id, q(m1, 3), t !== 8, NOW - t * DAY); // right, wrong, right -> streak 1: due
  for (let i = 0; i < 6; i++) add(m1.id, q(m1, 4), true, NOW - (40 - i) * DAY); // streak 6 -> 60 days, last 35 days ago: not due
  for (let i = 0; i < 6; i++) add(m1.id, q(m1, 5), true, NOW - (70 - i) * DAY); // last 65 days ago: due
  const d = buildDaily('ccna', NOW);
  const got = new Set(ids(d));
  for (const n of [0, 2, 3, 5]) assert.ok(got.has(q(m1, n)), `item ${n} should be due`);
  for (const n of [1, 4]) assert.ok(!got.has(q(m1, n)), `item ${n} should not be due`);
  assert.equal(d.counts.due, 4);
  assert.equal(dueCount('ccna', NOW), 4);
  // Most overdue first among reviews (one module, so interleaving keeps the order).
  assert.equal(ids(d)[0], q(m1, 3)); // 7 days since, 1-day interval: 6 days overdue

  // A miss made 7 minutes before "now" (yesterday, just before midnight) is not due yet.
  db.exec('DELETE FROM practice_attempts');
  const midnight = Date.parse('2026-06-10T00:00:00Z');
  add(m1.id, q(m1, 0), false, midnight - 2 * 60_000);
  assert.ok(!ids(buildDaily('ccna', midnight + 5 * 60_000)).includes(q(m1, 0)));
  assert.ok(ids(buildDaily('ccna', midnight + 9 * 60_000)).includes(q(m1, 0)));
});

test('generated and lab items are never asked', () => {
  const lab = modules.flatMap((m) => m.items.filter((i) => i.type === 'lab').map((i) => ({ m, i })))[0];
  assert.ok(lab, 'the course has a lab item');
  add(lab.m.id, lab.i.id, false, NOW - DAY);
  add(m1.id, 'gen:subnet-hosts:42', false, NOW - DAY);
  const d = buildDaily('ccna', NOW);
  for (const e of d.entries) if (e.kind === 'item') assert.ok(!e.item.id.startsWith('gen:') && e.item.type !== 'lab', e.item.id);
  assert.ok(d.entries.length > 0, 'fresh items from the started modules');
});

test('cap of 20, reviews at most 14, interleaved across modules', () => {
  for (const m of asked.slice(0, 6)) for (let n = 0; n < 6; n++) add(m.id, q(m, n), false, NOW - DAY - n * 1000);
  const d = buildDaily('ccna', NOW);
  assert.ok(d.entries.length <= 20);
  assert.ok(d.counts.due <= 14 && d.counts.due > 0);
  assert.ok(d.counts.due + d.counts.fresh <= 18);
  for (let i = 1; i < d.entries.length; i++) assert.notEqual(d.entries[i].module, d.entries[i - 1].module, `same module at ${i}`);
});

test('interleave avoids repeats when it can', () => {
  const xs = ['a', 'a', 'a', 'b', 'b', 'c'].map((module, i) => ({ module, i }));
  const out = interleave(xs);
  assert.equal(out.length, 6);
  for (let i = 1; i < out.length; i++) assert.notEqual(out[i].module, out[i - 1].module);
  assert.deepEqual(interleave([{ module: 'a' }, { module: 'a' }]).length, 2);
});

test('the order is stable for the day; answered entries drop out', () => {
  for (const m of [m1, m2, m3]) for (let n = 0; n < 3; n++) add(m.id, q(m, n), n !== 1, NOW - 2 * DAY);
  const a = buildDaily('ccna', NOW);
  assert.deepEqual(ids(buildDaily('ccna', NOW + 3600_000)), ids(a));
  const first = a.entries[0];
  assert.equal(first.kind, 'item');
  if (first.kind === 'item') add(first.module, first.item.id, true, NOW + 60_000);
  const b = buildDaily('ccna', NOW + 120_000);
  assert.deepEqual(ids(b), ids(a).slice(1));
  assert.equal(b.total, a.total);
});

test('one new build-it drill from a started module', () => {
  const drill = loadDrills('ccna')[0];
  if (!drill) return;
  const m = modules.find((x) => x.id === drill.module)!;
  add(m.id, m.items[0].id, true, NOW - 2 * DAY);
  const d = buildDaily('ccna', NOW);
  const drills = d.entries.filter((e) => e.kind === 'drill');
  assert.equal(drills.length, 1);
  assert.equal(dueCount('ccna', NOW), d.counts.due); // a new drill is not "due"
  // Passed 2 days ago once (1-day interval): due.
  db.prepare("INSERT INTO buildit_attempts (track, drill_id, mode, correct, created_at) VALUES ('ccna', ?, 'hints', 1, ?)").run(drill.id, iso(NOW - 2 * DAY));
  assert.ok(ids(buildDaily('ccna', NOW)).includes(drill.id));
});
