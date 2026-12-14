// Prove it: every module has a well-formed held-out set, runs never reuse practice items, and the
// whole path works: locked until mastered, sure-only scoring, explain grading (self and tutor),
// incidents, cooldown after a miss, and the two-week re-check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.LABPANE_DATA ??= mkdtempSync(path.join(tmpdir(), 'lp-prove-'));
const { db } = await import('./db.js');
const { loadCourse, findModule } = await import('./practice/course.js');
const { checkAnswer } = await import('./practice/check.js');
const { allItems } = await import('./practice/engine.js');
const { incidentDefs } = await import('./sim/labs.js');
const P = await import('./practice/proveit.js');
import type { PracticeItem } from './practice/types.js';

const course = loadCourse('ccna')!;
const modules = course.chapters.flatMap((c) => c.modules).filter((m) => !m.optional);
const model = (it: PracticeItem) => (it.type === 'short' ? (it.answer as string[])[0] : Array.isArray(it.answer) ? (it.answer as number[]).join(',') : (it.answer as number));

test('every module has a Prove it set: 9+ auto-graded items that accept their own answer, 3+ explain items with points', () => {
  for (const m of modules) {
    assert.ok(P.hasProveit(m), `${m.id}: no Prove it set`);
    const pv = m.proveit!;
    assert.ok(pv.filter((it) => it.type !== 'free').length >= 9, `${m.id}: too few auto items`);
    assert.ok(pv.filter((it) => it.type === 'free').length >= 3, `${m.id}: too few explain items`);
    for (const it of pv) {
      if (it.type === 'free') assert.ok(it.points!.length >= 2 && it.rubric, `${it.id}: points and rubric`);
      else assert.ok(checkAnswer(it, model(it))?.correct, `${it.id}: does not accept its own answer`);
      for (const x of [...(it.options ?? []), ...(it.steps ?? []), ...(it.points ?? [])]) assert.equal(typeof x, 'string', `${it.id}: non-string option or step`);
    }
  }
});

test('a run has 8 unseen questions and 2 explain items, never a practice item', () => {
  for (const m of modules) {
    const items = P.buildRun(m, new Set(), 42);
    const practice = new Set(allItems(m).map((it) => it.id));
    const prompts = new Set(allItems(m).map((it) => it.prompt));
    assert.equal(items.filter((it) => it.type !== 'free').length, P.PROVE.auto, m.id);
    assert.equal(items.filter((it) => it.type === 'free').length, P.PROVE.explain, m.id);
    for (const it of items) {
      assert.ok(!practice.has(it.id), `${m.id}: practice item ${it.id} in a run`);
      assert.ok(!prompts.has(it.prompt), `${m.id}: practice prompt reused`);
    }
  }
});

test('a second run prefers held-out items the learner has not seen', () => {
  const m = findModule('ccna', 'ch04-access')!.module;
  const first = P.buildRun(m, new Set(), 1);
  const second = P.buildRun(m, new Set(first.map((it) => it.id)), 2);
  const held = second.filter((it) => it.id.includes('/prove-') && it.type !== 'free');
  const repeats = held.filter((it) => first.some((f) => f.id === it.id)).length;
  // 9 held-out auto items, up to 8 used in the first run: at most a few can come back.
  assert.ok(repeats <= held.length - 1, `too many repeats: ${repeats}/${held.length}`);
});

const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400000).toISOString().replace('T', ' ').slice(0, 19);
function master(moduleId: string) {
  const m = findModule('ccna', moduleId)!.module;
  const ins = db.prepare('INSERT INTO practice_attempts (track, module, item_id, answer, correct, created_at) VALUES (?, ?, ?, ?, 1, ?)');
  for (const it of allItems(m)) ins.run('ccna', moduleId, it.id, 'x', iso(6));
  for (const it of allItems(m).slice(0, 20)) ins.run('ccna', moduleId, it.id, 'x', iso(1));
}
function answerAll(run: ReturnType<typeof P.getRun>, opts: { wrong?: number; unsure?: number } = {}) {
  const m = findModule('ccna', run!.module)!.module;
  const raw = JSON.parse((db.prepare('SELECT items FROM prove_runs WHERE id = ?').get(run!.id) as { items: string }).items) as PracticeItem[];
  const a = { answers: {} as Record<string, string | number>, sure: {} as Record<string, boolean>, explain: {} as Record<string, string> };
  let k = 0;
  for (const it of raw) {
    if (it.type === 'free') {
      a.explain[it.id] = 'Because the broadcast stays inside its own VLAN, so the other host never hears it.';
      continue;
    }
    const wrong = k < (opts.wrong ?? 0);
    a.answers[it.id] = wrong ? (it.type === 'mcq' ? ((it.answer as number) + 1) % it.options!.length : 'nonsense') : model(it);
    a.sure[it.id] = !(k >= (opts.wrong ?? 0) && k < (opts.wrong ?? 0) + (opts.unsure ?? 0));
    k++;
  }
  void m;
  return a;
}

test('locked until mastered, then pass with self-graded explanations; proven needs the incidents', () => {
  const id = 'ch04-access';
  assert.equal(P.proveStatus('ccna', id).canStart, false);
  assert.throws(() => P.startRun('ccna', id), /first/);
  master(id);
  const st = P.proveStatus('ccna', id);
  assert.ok(st.mastered, 'seeded attempts should master the module');
  assert.ok(st.canStart, st.reason ?? '');
  const run = P.startRun('ccna', id);
  assert.equal(run.items.length, 10);
  assert.ok(run.items.every((it: any) => it.answer === undefined), 'answers must not reach the browser');
  // 1 wrong + 1 right-but-unsure still passes (7/8 sure and right is the bar)? No: that leaves 6.
  const after = P.submitRun(run.id, answerAll(run, { wrong: 1, unsure: 1 }));
  assert.equal(after.status, 'done');
  assert.equal(after.passed, false);
  assert.equal(after.result.sureRight, 6);
  assert.equal(after.result.review.filter((r: any) => r.verdict === 'guess').length, 1);
  // Cooldown after a miss.
  const cool = P.proveStatus('ccna', id);
  assert.equal(cool.canStart, false);
  assert.ok(cool.cooldownUntil);
  db.prepare("UPDATE prove_runs SET finished_at = ? WHERE id = ?").run(new Date(Date.now() - 21 * 3600000).toISOString(), run.id);
  const run2 = P.startRun('ccna', id);
  const r2 = P.submitRun(run2.id, answerAll(run2, { unsure: 1 }));
  assert.equal(r2.status, 'explain', '7/8 sure and right moves on to the explanations');
  const ticks = Object.fromEntries(r2.result.explain.map((e: any) => [e.id, e.points.map(() => true)]));
  ticks[r2.result.explain[0].id][0] = false;
  const done = P.selfGradeRun(run2.id, ticks);
  assert.equal(done.passed, true);
  const s = P.proveStatus('ccna', id);
  assert.ok(s.passed);
  assert.equal(s.proven, false, 'incidents still missing');
  assert.equal(s.canStart, false, 're-check opens after two weeks');
  // Two incidents solved, one of them with a hint: proven.
  const incs = [...incidentDefs().values()].filter((i) => i.module === id).slice(0, 2);
  const ins = db.prepare("INSERT INTO incident_runs (incident, module, finished_at, outcome, seconds, hints, stars) VALUES (?, ?, datetime('now'), 'solved', 300, ?, 2)");
  ins.run(incs[0].id, id, 0);
  ins.run(incs[1].id, id, 2); // two hints: does not count
  assert.equal(P.proveStatus('ccna', id).proven, false);
  ins.run(incs[1].id, id, 1);
  const p = P.proveStatus('ccna', id);
  assert.ok(p.proven);
  assert.equal(P.proveBadges('ccna', [id])[id], 'proven');
  // Two weeks later the re-check opens; passing it marks the module retained.
  db.prepare('UPDATE prove_runs SET started_at = ?, finished_at = ? WHERE id = ?').run(new Date(Date.now() - 15 * 86400000).toISOString(), new Date(Date.now() - 15 * 86400000).toISOString(), run2.id);
  db.prepare('UPDATE prove_runs SET started_at = ?, finished_at = ? WHERE id = ?').run(new Date(Date.now() - 16 * 86400000).toISOString(), new Date(Date.now() - 16 * 86400000).toISOString(), run.id);
  assert.ok(P.proveStatus('ccna', id).canStart);
  const run3 = P.startRun('ccna', id);
  const r3 = P.submitRun(run3.id, answerAll(run3));
  P.selfGradeRun(run3.id, Object.fromEntries(r3.result.explain.map((e: any) => [e.id, e.points.map(() => true)])));
  assert.ok(P.proveStatus('ccna', id).retained);
  assert.equal(P.proveBadges('ccna', [id])[id], 'retained');
});

test('explain items: an untouched answer fails, the tutor can grade a teach-back', () => {
  const id = 'ch05-edge';
  master(id);
  const run = P.startRun('ccna', id);
  const r = P.submitRun(run.id, answerAll(run));
  assert.equal(r.status, 'explain');
  // Self-grade with nothing ticked on one answer fails.
  const ticks = Object.fromEntries(r.result.explain.map((e: any, k: number) => [e.id, e.points.map(() => k > 0)]));
  assert.equal(P.selfGradeRun(run.id, ticks).passed, false);
  db.prepare("UPDATE prove_runs SET finished_at = ? WHERE id = ?").run(new Date(Date.now() - 21 * 3600000).toISOString(), run.id);
  const run2 = P.startRun('ccna', id);
  P.submitRun(run2.id, answerAll(run2));
  const prompt = P.startTeachback(run2.id, 'sess-1');
  assert.match(prompt, /Prove it teach-back/);
  assert.equal(P.getRun(run2.id)!.status, 'tutor');
  assert.throws(() => P.tutorGradeRun('other-session', true, 'x'));
  const done = P.tutorGradeRun('sess-1', true, 'Solid.');
  assert.equal(done.passed, true);
  assert.equal(done.result.grader, 'tutor');
});

test('an empty explanation ends the run as not passed', () => {
  const id = 'ch06-static';
  master(id);
  const run = P.startRun('ccna', id);
  const a = answerAll(run);
  a.explain[Object.keys(a.explain)[0]] = '   ';
  const r = P.submitRun(run.id, a);
  assert.equal(r.status, 'done');
  assert.equal(r.passed, false);
});
