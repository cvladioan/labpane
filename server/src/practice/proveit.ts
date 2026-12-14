// Prove it: the last gate of a module, for "do I really understand this?" rather than "can I answer the bank?".
// Unseen questions (held-out items plus fresh template variants), every answer marked sure or not sure (only
// sure-and-right counts), two explain-why answers graded against key points (by the tutor for the owner,
// self-graded otherwise), and the module's incidents solved with at most one hint. A second pass two weeks
// later marks the module Retained.
import { randomUUID } from 'node:crypto';
import { db, isOwner } from '../db.js';
import { findModule, type ModuleDef } from './course.js';
import { generate } from './generators.js';
import { checkAnswer, answerText, expectedText } from './check.js';
import { moduleStats, publicItem } from './engine.js';
import { incidentDefs } from '../sim/labs.js';
import './incidents.js'; // creates incident_runs
import { rng } from './rng.js';
import type { PracticeItem } from './types.js';

export const PROVE = {
  auto: 8, // auto-graded questions per run
  fresh: 2, // of those, at most this many are new variants from the module's templates
  explain: 2, // explain-why answers per run
  pass: 7, // sure-and-right answers needed out of `auto`
  explainPass: 0.75, // share of key points covered across the explain answers
  cooldownHours: 20, // after a failed run
  retainDays: 14, // a second pass this long after the first marks the module Retained
  incidents: 2, // incidents to solve (or all of them, when the module has fewer)
  maxHints: 1, // hints allowed on those incidents
};

db.exec(`CREATE TABLE IF NOT EXISTS prove_runs (
  id TEXT PRIMARY KEY,
  track TEXT NOT NULL,
  module TEXT NOT NULL,
  items TEXT NOT NULL,
  answers TEXT,
  result TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  passed INTEGER,
  session_id TEXT,
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT
)`);

export class ProveError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

interface RunRow {
  id: string;
  track: string;
  module: string;
  items: string;
  answers: string | null;
  result: string | null;
  status: 'open' | 'explain' | 'tutor' | 'done';
  passed: number | null;
  session_id: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface ProveAnswers {
  answers: Record<string, string | number>;
  sure: Record<string, boolean>;
  explain: Record<string, string>;
}

const AUTO = ['mcq', 'short', 'multi', 'match', 'order'];
const autoGraded = (it: PracticeItem) => (it.step ?? 1) === 1 && AUTO.includes(it.type);

function mod(track: string, moduleId: string) {
  const f = findModule(track, moduleId);
  if (!f) throw new ProveError('No such module', 404);
  return f.module;
}

/** Can this module have a Prove it check at all? */
export const hasProveit = (m: ModuleDef) => (m.proveit ?? []).some((it) => it.type === 'free') && (m.proveit ?? []).filter(autoGraded).length >= 4;

/** The module's incidents solved with at most PROVE.maxHints hints. */
function incidentState(moduleId: string) {
  const defs = [...incidentDefs().values()].filter((i) => i.module === moduleId);
  const rows = db
    .prepare("SELECT DISTINCT incident FROM incident_runs WHERE module = ? AND outcome = 'solved' AND hints <= ?")
    .all(moduleId, PROVE.maxHints) as { incident: string }[];
  const clean = new Set(rows.map((r) => r.incident));
  const need = Math.min(PROVE.incidents, defs.length);
  const have = defs.filter((d) => clean.has(d.id)).length;
  return { total: defs.length, need, have, ok: have >= need };
}

const rowsOf = (moduleId: string) => db.prepare('SELECT * FROM prove_runs WHERE module = ? ORDER BY started_at').all(moduleId) as unknown as RunRow[];
const day = (iso: string) => iso.slice(0, 10);

/** Everything the Progress tab needs: what is done, what is left, and whether a run can start now. */
export function proveStatus(track: string, moduleId: string, now = Date.now()) {
  const m = mod(track, moduleId);
  const stats = moduleStats(m);
  const runs = rowsOf(moduleId);
  const passes = runs.filter((r) => r.passed === 1);
  const first = passes[0];
  const incidents = incidentState(moduleId);
  const proven = !!first && stats.mastered && incidents.ok;
  const firstAt = first ? Date.parse(first.finished_at ?? first.started_at) : null;
  const retainDue = firstAt ? firstAt + PROVE.retainDays * 86400000 : null;
  const retainedRun = retainDue ? passes.find((r) => Date.parse(r.finished_at ?? r.started_at) >= retainDue) : undefined;
  const lastFail = [...runs].reverse().find((r) => r.passed === 0);
  const cooldownUntil = lastFail?.finished_at ? Date.parse(lastFail.finished_at) + PROVE.cooldownHours * 3600000 : 0;
  const open = runs.find((r) => r.status !== 'done');
  const available = hasProveit(m);
  let reason: string | null = null;
  if (!available) reason = 'This module has no Prove it check yet.';
  else if (!stats.mastered) reason = stats.learned ? 'Pass the 3-day check first.' : 'Answer every item right once and get 85% on your last 20 first.';
  else if (cooldownUntil > now) reason = `Go over what you missed. You can try again from ${new Date(cooldownUntil).toISOString()}.`;
  else if (retainDue && passes.length && !retainedRun && now < retainDue) reason = `Passed. The re-check opens on ${day(new Date(retainDue).toISOString())}.`;
  else if (retainedRun) reason = 'Proven and retained. You can still take it again any time.';
  return {
    module: moduleId,
    available,
    canStart: available && stats.mastered && cooldownUntil <= now && (!retainDue || !!retainedRun || now >= retainDue || !passes.length),
    reason,
    learned: stats.learned,
    mastered: stats.mastered,
    passed: !!first,
    passedAt: first ? first.finished_at : null,
    incidents,
    proven,
    retained: proven && !!retainedRun,
    retainDue: retainDue ? new Date(retainDue).toISOString() : null,
    cooldownUntil: cooldownUntil > now ? new Date(cooldownUntil).toISOString() : null,
    openRun: open ? open.id : null,
    runs: runs.map((r) => {
      const res = r.result ? JSON.parse(r.result) : null;
      return { id: r.id, startedAt: r.started_at, finishedAt: r.finished_at, status: r.status, passed: r.passed === null ? null : r.passed === 1, sureRight: res?.sureRight ?? null, total: res?.total ?? null };
    }),
    rule: { ...PROVE },
  };
}

/** Badges for the course menu: proven / retained per module, cheap enough to call for every module. */
export function proveBadges(track: string, moduleIds: string[]) {
  const out: Record<string, 'proven' | 'retained'> = {};
  for (const id of moduleIds) {
    const any = db.prepare('SELECT 1 FROM prove_runs WHERE module = ? AND passed = 1 LIMIT 1').get(id);
    if (!any) continue;
    try {
      const s = proveStatus(track, id);
      if (s.retained) out[id] = 'retained';
      else if (s.proven) out[id] = 'proven';
    } catch {
      /* module gone */
    }
  }
  return out;
}

/** Pick the run's questions: held-out items not seen in earlier runs first, plus fresh template variants. */
export function buildRun(m: ModuleDef, seen: Set<string>, seed = Date.now()) {
  const r = rng(seed);
  const pool = m.proveit ?? [];
  const unseenFirst = (list: PracticeItem[]) => [...r.shuffle(list.filter((it) => !seen.has(it.id))), ...r.shuffle(list.filter((it) => seen.has(it.id)))];
  const autos = unseenFirst(pool.filter(autoGraded));
  const explains = unseenFirst(pool.filter((it) => it.type === 'free'));
  const fresh: PracticeItem[] = [];
  const gens = (m.bankFrom ?? m.generators).filter((g) => !g.type.startsWith('lab-'));
  for (let guard = 0; gens.length && fresh.length < PROVE.fresh && guard < 20; guard++) {
    try {
      const it = generate(r.pick(gens).type, r.int(1, 2 ** 30));
      if (autoGraded(it) && !fresh.some((f) => f.prompt === it.prompt) && !m.items.some((b) => b.prompt === it.prompt)) fresh.push(it);
    } catch {
      /* a template that cannot make an item here */
    }
  }
  const held = autos.slice(0, PROVE.auto - fresh.length);
  const items = r.shuffle([...held, ...fresh]).concat(explains.slice(0, PROVE.explain));
  return items;
}

const viewOf = (it: PracticeItem) => ({ ...publicItem(it), hints: undefined, explainWhy: it.type === 'free' });

export function startRun(track: string, moduleId: string) {
  const st = proveStatus(track, moduleId);
  if (st.openRun) return getRun(st.openRun)!;
  if (!st.canStart) throw new ProveError(st.reason ?? 'Not available yet');
  const m = mod(track, moduleId);
  const seen = new Set(rowsOf(moduleId).flatMap((r) => (JSON.parse(r.items) as PracticeItem[]).map((it) => it.id)));
  const items = buildRun(m, seen);
  const id = randomUUID();
  db.prepare('INSERT INTO prove_runs (id, track, module, items) VALUES (?, ?, ?, ?)').run(id, track, moduleId, JSON.stringify(items));
  return getRun(id)!;
}

function row(id: string) {
  const r = db.prepare('SELECT * FROM prove_runs WHERE id = ?').get(id) as unknown as RunRow | undefined;
  if (!r) throw new ProveError('No such run', 404);
  return r;
}

export function getRun(id: string) {
  const r = db.prepare('SELECT * FROM prove_runs WHERE id = ?').get(id) as unknown as RunRow | undefined;
  if (!r) return undefined;
  const items = JSON.parse(r.items) as PracticeItem[];
  const m = findModule(r.track, r.module)?.module;
  return {
    id: r.id,
    module: r.module,
    moduleTitle: m?.title ?? r.module,
    status: r.status,
    passed: r.passed === null ? null : r.passed === 1,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    items: items.map(viewOf),
    saved: r.answers ? (JSON.parse(r.answers) as ProveAnswers) : { answers: {}, sure: {}, explain: {} },
    result: r.result ? JSON.parse(r.result) : undefined,
    rule: { auto: items.filter((it) => it.type !== 'free').length, pass: PROVE.pass, explainPass: PROVE.explainPass },
  };
}

export function saveRun(id: string, a: ProveAnswers) {
  const r = row(id);
  if (r.status !== 'open') return false;
  db.prepare('UPDATE prove_runs SET answers = ? WHERE id = ?').run(JSON.stringify(clean(a)), id);
  return true;
}

function clean(a: Partial<ProveAnswers> | undefined): ProveAnswers {
  return { answers: a?.answers ?? {}, sure: a?.sure ?? {}, explain: Object.fromEntries(Object.entries(a?.explain ?? {}).map(([k, v]) => [k, String(v).slice(0, 4000)])) };
}

/** Grade the auto part. Passing it moves the run on to the explain grading; failing it ends the run. */
export function submitRun(id: string, input: ProveAnswers) {
  const r = row(id);
  if (r.status !== 'open') return getRun(id)!;
  const a = clean(input);
  const items = JSON.parse(r.items) as PracticeItem[];
  const autos = items.filter((it) => it.type !== 'free');
  const pass = Math.min(PROVE.pass, autos.length - 1);
  const review = autos.map((it) => {
    const v = a.answers[it.id];
    const given = v === undefined || v === '' ? undefined : v;
    const res = given === undefined ? { correct: false, expected: expectedText(it) } : checkAnswer(it, given)!;
    const sure = a.sure[it.id] === true;
    return {
      id: it.id,
      type: it.type,
      prompt: it.prompt,
      given: given === undefined ? undefined : answerText(it, given),
      expected: res.expected,
      correct: res.correct,
      sure,
      // A right answer you were not sure of is a guess as far as this check goes; a sure miss is a misconception.
      verdict: res.correct ? (sure ? 'proven' : 'guess') : sure ? 'misconception' : 'gap',
      explain: it.explain,
    };
  });
  const sureRight = review.filter((x) => x.verdict === 'proven').length;
  const explain = items
    .filter((it) => it.type === 'free')
    .map((it) => ({ id: it.id, prompt: it.prompt, answer: a.explain[it.id] ?? '', points: it.points ?? [], rubric: it.rubric ?? '' }));
  const autoPassed = sureRight >= pass;
  const result = { review, sureRight, correct: review.filter((x) => x.correct).length, total: autos.length, pass, autoPassed, explain, explainScore: null as number | null, grader: null as string | null, feedback: null as string | null };
  const missedAll = explain.some((e) => !e.answer.trim());
  if (!autoPassed || missedAll) {
    if (missedAll && autoPassed) result.feedback = 'An explain-why answer was left empty.';
    db.prepare("UPDATE prove_runs SET answers = ?, result = ?, status = 'done', passed = 0, finished_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(JSON.stringify(a), JSON.stringify(result), id);
  } else {
    db.prepare("UPDATE prove_runs SET answers = ?, result = ?, status = 'explain' WHERE id = ?").run(JSON.stringify(a), JSON.stringify(result), id);
  }
  return getRun(id)!;
}

function finish(id: string, passed: boolean, patch: Record<string, unknown>) {
  const r = row(id);
  const result = { ...JSON.parse(r.result ?? '{}'), ...patch };
  db.prepare("UPDATE prove_runs SET result = ?, status = 'done', passed = ?, finished_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(JSON.stringify(result), passed ? 1 : 0, id);
  return getRun(id)!;
}

/** Learner ticks which key points their explanation made. Every answer needs at least one, and 75% overall. */
export function selfGradeRun(id: string, ticks: Record<string, boolean[]>) {
  const r = row(id);
  if (r.status !== 'explain') throw new ProveError('This run is not waiting for explain grading');
  const res = JSON.parse(r.result ?? '{}');
  let got = 0;
  let total = 0;
  let empty = false;
  const explain = (res.explain as { id: string; points: string[] }[]).map((e) => {
    const t = e.points.map((_, k) => ticks?.[e.id]?.[k] === true);
    const n = t.filter(Boolean).length;
    got += n;
    total += e.points.length;
    if (!n) empty = true;
    return { ...e, ticks: t };
  });
  const score = total ? got / total : 0;
  return finish(id, !empty && score >= PROVE.explainPass, { explain, explainScore: score, grader: 'self' });
}

/** The tutor's verdict after a teach-back (owner only). */
export function tutorGradeRun(sessionId: string, passed: boolean, feedback: string, covered?: Record<string, boolean[]>) {
  const r = db.prepare("SELECT * FROM prove_runs WHERE session_id = ? AND status = 'tutor' ORDER BY started_at DESC LIMIT 1").get(sessionId) as unknown as RunRow | undefined;
  if (!r) throw new ProveError('No teach-back is waiting in this session');
  const res = JSON.parse(r.result ?? '{}');
  const explain = (res.explain as { id: string; points: string[] }[]).map((e) => ({ ...e, ticks: e.points.map((_, k) => (covered?.[e.id] ? covered[e.id][k] === true : passed)) }));
  const all = explain.flatMap((e) => (e as any).ticks as boolean[]);
  const score = covered && all.length ? all.filter(Boolean).length / all.length : passed ? 1 : 0;
  return finish(r.id, passed, { explain, explainScore: score, grader: 'tutor', feedback: feedback.slice(0, 2000) });
}

/** Owner: hand the explain answers to the tutor in a teach-back session. Returns the prompt to send there. */
export function startTeachback(id: string, sessionId: string) {
  if (!isOwner()) throw new ProveError('Only the owner account has the tutor', 403);
  const r = row(id);
  if (r.status !== 'explain' && r.status !== 'tutor') throw new ProveError('This run is not waiting for explain grading');
  db.prepare("UPDATE prove_runs SET status = 'tutor', session_id = ? WHERE id = ?").run(sessionId, id);
  const res = JSON.parse(r.result ?? '{}');
  const title = findModule(r.track, r.module)?.module.title ?? r.module;
  const parts = (res.explain as { id: string; prompt: string; answer: string; points: string[] }[]).map(
    (e, k) => `Question ${k + 1} (${e.id}): ${e.prompt}\nMy answer: ${e.answer || '(empty)'}\nKey points it should make: ${e.points.map((p, i) => `[${i + 1}] ${p}`).join(' ')}`,
  );
  return [
    `Prove it teach-back for "${title}". I passed the unseen questions; now check that I can explain it.`,
    ...parts,
    `Go through my answers one at a time. Where a key point is missing or vague, ask me a "why" or "what if" follow-up instead of telling me, and let me answer. When you are satisfied, or after at most three follow-ups per question, call prove_it_result with passed (true only if I explained every question soundly, including after follow-ups) and which key points I covered.`,
  ].join('\n\n');
}

/** Owner can drop back to self-grading if they do not want the tutor after all. */
export function cancelTeachback(id: string) {
  const r = row(id);
  if (r.status === 'tutor') db.prepare("UPDATE prove_runs SET status = 'explain', session_id = NULL WHERE id = ?").run(id);
  return getRun(id)!;
}

export { autoGraded as proveAutoGraded };
