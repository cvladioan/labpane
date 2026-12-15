// Timed mock exams: mixed items from every chapter, weighted like the CCNA v2.0 blueprint,
// no feedback until the end, then a score per exam domain.
import { randomUUID } from 'node:crypto';
import { db } from '../db.js';
import { loadCourse, type ModuleDef } from './course.js';
import { generate } from './generators.js';
import { checkAnswer, answerText, expectedText } from './check.js';
import { allItems, publicItem, recordAttempt } from './engine.js';
import { rng } from './rng.js';
import type { PracticeItem } from './types.js';

export const CCNA_DOMAINS = [
  { id: '1', name: 'Network infrastructure and connectivity', weight: 0.25 },
  { id: '2', name: 'Switching and network access', weight: 0.25 },
  { id: '3', name: 'IP routing', weight: 0.2 },
  { id: '4', name: 'Network services and security', weight: 0.2 },
  { id: '5', name: 'AI, network operations and management', weight: 0.1 },
];
// CKA curriculum v1.37 (CNCF): exam tags 1.x storage ... 5.x services and networking.
export const CKA_DOMAINS = [
  { id: '1', name: 'Storage', weight: 0.1 },
  { id: '2', name: 'Troubleshooting', weight: 0.3 },
  { id: '3', name: 'Workloads and scheduling', weight: 0.15 },
  { id: '4', name: 'Cluster architecture, installation and configuration', weight: 0.25 },
  { id: '5', name: 'Services and networking', weight: 0.2 },
];
export const DOMAINS = CCNA_DOMAINS;
export const domainsFor = (track: string) => (track === 'cka' ? CKA_DOMAINS : CCNA_DOMAINS);
export const EXAM_SIZES = [20, 50, 100] as const;
export const SECONDS_PER_ITEM = 72; // 100 items in 120 minutes
export const PASS_TARGET = 0.85; // Cisco does not publish a cut score; aim well above ~82%

db.exec(`CREATE TABLE IF NOT EXISTS exams (
  id TEXT PRIMARY KEY,
  track TEXT NOT NULL,
  size INTEGER NOT NULL,
  items TEXT NOT NULL,
  answers TEXT,
  result TEXT,
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT
);`);

interface ExamItem {
  item: PracticeItem;
  module: string;
  moduleTitle: string;
  domain: string;
  testlet?: boolean; // one step of a scenario served whole
}
interface ExamRow {
  id: string;
  track: string;
  size: number;
  items: string;
  answers: string | null;
  result: string | null;
  started_at: string;
  finished_at: string | null;
}

const domainOf = (m: ModuleDef) => (m.exam?.[0] ?? '').split('.')[0];
// Later steps of a multi-step item lean on the step before, so exams only use step 1.
const autoGraded = (it: PracticeItem) => (it.step ?? 1) === 1 && ['mcq', 'short', 'multi', 'match', 'order'].includes(it.type);

const TESTLET_TYPES = ['mcq', 'short', 'multi', 'match', 'order'];
/** Share of each domain's questions that come as testlets: one scenario, several linked questions. */
export const TESTLET_SHARE = 0.2;

/** Multi-step chains usable as exam testlets: 2-4 auto-graded steps on one exhibit, level 3 or 4. */
function testletsOf(m: ModuleDef): PracticeItem[][] {
  const by = new Map<string, PracticeItem[]>();
  for (const it of allItems(m)) if (it.chain) by.set(it.chain, [...(by.get(it.chain) ?? []), it]);
  return [...by.values()].filter(
    (c) => c.length >= 2 && c.length <= 4 && c.length === c[0].of && c.every((s) => TESTLET_TYPES.includes(s.type)) && (c[0].level ?? 0) >= 3,
  );
}

/**
 * Pick `size` items: per-domain counts by blueprint weight, about a fifth of them as testlets
 * (every step of one scenario, kept together and in order), ~1 in 4 singles from generators,
 * no module over-represented.
 */
export function buildExam(track: string, size: number, seed = Date.now()): ExamItem[] {
  const course = loadCourse(track);
  if (!course) throw new Error('No course for this track');
  const r = rng(seed);
  const mods = course.chapters.flatMap((c) => c.modules).filter((m) => !m.optional && !m.id.startsWith('ch12'));
  const DOMAINS = domainsFor(track);
  const counts = DOMAINS.map((d) => Math.round(size * d.weight));
  counts[0] += size - counts.reduce((a, b) => a + b, 0);
  const units: ExamItem[][] = [];
  // Item ids are unique per module only (u1, bank3 ...); answers are keyed by id, so never serve one id twice.
  const ids = new Set<string>();
  DOMAINS.forEach((d, di) => {
    const dm = mods.filter((m) => domainOf(m) === d.id);
    if (!dm.length) return;
    let need = counts[di];
    // Testlets first, from different modules where possible.
    const used = new Set<string>();
    let budget = Math.round(need * TESTLET_SHARE);
    if (di === 0 && budget < 3) budget = 3; // a short exam still gets one scenario
    const pool = r.shuffle(dm.flatMap((m) => r.shuffle(testletsOf(m)).slice(0, 2).map((c) => ({ m, c }))));
    for (const { m, c } of pool) {
      if (budget < 2) break;
      if (c.length > budget || [...used].some((u) => u.startsWith(m.id + '/')) || c.some((it) => ids.has(it.id))) continue;
      c.forEach((it) => ids.add(it.id));
      units.push(c.map((it) => ({ item: it, module: m.id, moduleTitle: m.title, domain: d.id, testlet: true })));
      used.add(`${m.id}/${c[0].chain}`);
      budget -= c.length;
      need -= c.length;
    }
    const usedChains = new Set([...used].map((u) => u.split('/')[1]));
    // Round-robin over shuffled modules so the domain's topics are spread.
    const queues = r.shuffle(dm).map((m) => ({ m, items: r.shuffle(allItems(m).filter((it) => autoGraded(it) && !usedChains.has(it.chain ?? ''))), gens: m.generators }));
    let guard = 0;
    while (need > 0 && guard++ < 5000) {
      const q = queues[guard % queues.length];
      let it: PracticeItem | undefined;
      if (q.gens.length && r.next() < 0.25) {
        const g = r.pick(q.gens);
        const cand = generate(g.type, r.int(1, 2 ** 30));
        if (autoGraded(cand)) it = cand;
      }
      it ??= q.items.pop();
      if (!it || ids.has(it.id)) continue;
      ids.add(it.id);
      units.push([{ item: it, module: q.m.id, moduleTitle: q.m.title, domain: d.id }]);
      need--;
    }
  });
  return r.shuffle(units).flat();
}

const viewOf = (e: ExamItem) => ({ ...publicItem(e.item), hints: undefined, testlet: e.testlet ? e.item.chain : undefined, module: e.module, moduleTitle: e.moduleTitle, domain: e.domain });

export function startExam(track: string, size: number) {
  if (!(EXAM_SIZES as readonly number[]).includes(size)) throw new Error('bad size');
  const items = buildExam(track, size);
  const id = randomUUID();
  db.prepare('INSERT INTO exams (id, track, size, items) VALUES (?, ?, ?, ?)').run(id, track, items.length, JSON.stringify(items));
  return getExam(id)!;
}

export function getExam(id: string) {
  const row = db.prepare('SELECT * FROM exams WHERE id = ?').get(id) as ExamRow | undefined;
  if (!row) return undefined;
  const items = JSON.parse(row.items) as ExamItem[];
  return {
    id: row.id,
    size: row.size,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    durationSec: row.size * SECONDS_PER_ITEM,
    items: items.map(viewOf),
    answers: row.answers ? JSON.parse(row.answers) : {},
    result: row.result ? JSON.parse(row.result) : undefined,
  };
}

/** Save answers in progress (so a reload does not lose them). */
export function saveAnswers(id: string, answers: Record<string, string | number>) {
  const row = db.prepare('SELECT finished_at FROM exams WHERE id = ?').get(id) as { finished_at: string | null } | undefined;
  if (!row || row.finished_at) return false;
  db.prepare('UPDATE exams SET answers = ? WHERE id = ?').run(JSON.stringify(answers ?? {}), id);
  return true;
}

export function submitExam(id: string, answers: Record<string, string | number>) {
  const row = db.prepare('SELECT * FROM exams WHERE id = ?').get(id) as ExamRow | undefined;
  if (!row) return undefined;
  if (row.result) return JSON.parse(row.result);
  const items = JSON.parse(row.items) as ExamItem[];
  const per = new Map<string, { correct: number; total: number }>();
  const perModule = new Map<string, { title: string; correct: number; total: number }>();
  const review = items.map((e) => {
    const a = answers?.[e.item.id];
    const given = a === undefined || a === '' ? undefined : a;
    const res = given === undefined ? { correct: false, expected: expectedText(e.item) } : checkAnswer(e.item, given)!;
    const d = per.get(e.domain) ?? { correct: 0, total: 0 };
    d.total++;
    if (res.correct) d.correct++;
    per.set(e.domain, d);
    const pm = perModule.get(e.module) ?? { title: e.moduleTitle, correct: 0, total: 0 };
    pm.total++;
    if (res.correct) pm.correct++;
    perModule.set(e.module, pm);
    // Exam answers count as practice too, so misses come back in the module.
    if (given !== undefined) recordAttempt(row.track, e.module, e.item.id, String(given), res.correct);
    return {
      id: e.item.id,
      type: e.item.type,
      prompt: e.item.prompt,
      options: e.item.options,
      given: given !== undefined ? answerText(e.item, given) : given,
      expected: res.expected,
      correct: res.correct,
      explain: e.item.explain,
      testlet: e.testlet ? { step: e.item.step, of: e.item.of } : undefined,
      module: e.module,
      moduleTitle: e.moduleTitle,
      domain: e.domain,
    };
  });
  const correct = review.filter((x) => x.correct).length;
  const result = {
    score: items.length ? correct / items.length : 0,
    correct,
    total: items.length,
    target: PASS_TARGET,
    domains: domainsFor(row.track).map((d) => ({ id: d.id, name: d.name, weight: d.weight, ...(per.get(d.id) ?? { correct: 0, total: 0 }) })),
    weakest: [...perModule.entries()]
      .map(([module, v]) => ({ module, ...v, pct: v.correct / v.total }))
      .filter((m) => m.correct < m.total)
      .sort((a, b) => a.pct - b.pct || b.total - a.total)
      .slice(0, 5),
    review,
  };
  db.prepare("UPDATE exams SET answers = ?, result = ?, finished_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(JSON.stringify(answers ?? {}), JSON.stringify(result), id);
  return result;
}

export function listExams(track: string) {
  const rows = db.prepare('SELECT id, size, result, started_at, finished_at FROM exams WHERE track = ? ORDER BY started_at DESC LIMIT 50').all(track) as Pick<ExamRow, 'id' | 'size' | 'result' | 'started_at' | 'finished_at'>[];
  return rows.map((r) => {
    const res = r.result ? JSON.parse(r.result) : undefined;
    return { id: r.id, size: r.size, startedAt: r.started_at, finishedAt: r.finished_at, score: res?.score, domains: res?.domains };
  });
}

/** Exam readiness: practice accuracy and coverage per blueprint domain, latest mock exam, study streak. */
export function readiness(track: string) {
  const course = loadCourse(track);
  if (!course) return undefined;
  const mods = course.chapters.flatMap((c) => c.modules).filter((m) => !m.optional && !m.id.startsWith('ch12'));
  const rows = db.prepare('SELECT module, item_id, correct, created_at FROM practice_attempts WHERE track = ? ORDER BY id').all(track) as { module: string; item_id: string; correct: number; created_at: string }[];
  const byModule = new Map<string, typeof rows>();
  for (const r of rows) byModule.set(r.module, [...(byModule.get(r.module) ?? []), r]);
  const last = listExams(track).find((e) => e.score !== undefined);
  const domains = domainsFor(track).map((d) => {
    const dm = mods.filter((m) => domainOf(m) === d.id);
    const attempts = dm.flatMap((m) => byModule.get(m.id) ?? []);
    const recent = attempts.slice(-60);
    const started = dm.filter((m) => (byModule.get(m.id) ?? []).length > 0).length;
    const accuracy = recent.length ? recent.filter((r) => r.correct).length / recent.length : null;
    const exam = last?.domains?.find((x: any) => x.id === d.id);
    const examPct = exam && exam.total ? exam.correct / exam.total : null;
    // Ready = most modules started, recent practice accuracy and last exam both at target.
    const coverage = dm.length ? started / dm.length : 0;
    const status = coverage >= 0.8 && (accuracy ?? 0) >= PASS_TARGET && (examPct === null || examPct >= PASS_TARGET) ? 'ready' : attempts.length ? 'working' : 'not started';
    return { ...d, modules: dm.length, started, attempts: attempts.length, accuracy, exam: examPct, status, weakest: dm.filter((m) => !(byModule.get(m.id) ?? []).length).slice(0, 3).map((m) => ({ id: m.id, title: m.title })) };
  });
  const days = [...new Set(rows.map((r) => r.created_at.slice(0, 10)))].sort();
  let streak = 0;
  const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const set = new Set(days);
  for (let n = set.has(day(0)) ? 0 : 1; set.has(day(n)); n++) streak++;
  return {
    domains,
    totals: { attempts: rows.length, correct: rows.filter((r) => r.correct).length, today: rows.filter((r) => r.created_at.slice(0, 10) === day(0)).length, days: days.length, streak },
    lastExam: last ? { score: last.score, size: last.size, at: last.startedAt } : null,
    target: PASS_TARGET,
  };
}
