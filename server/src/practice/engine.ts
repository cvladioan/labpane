// Practice engine: picks the next item for a module, checks answers, keeps per-module progress.
import { db } from '../db.js';
import { findModule, type ModuleDef } from './course.js';
import { generate } from './generators.js';
import { checkAnswer } from './check.js';
import type { PracticeItem } from './types.js';
import { LEVELS, LEVEL_PASS, GEN_LEVEL, levelOf, levelOfId } from './levels.js';

db.exec(`CREATE TABLE IF NOT EXISTS practice_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  track TEXT NOT NULL,
  module TEXT NOT NULL,
  item_id TEXT NOT NULL,
  answer TEXT,
  correct INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS practice_module ON practice_attempts(module, id);
CREATE TABLE IF NOT EXISTS practice_custom (
  id TEXT PRIMARY KEY,
  track TEXT NOT NULL,
  module TEXT NOT NULL,
  item TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);`);

/** Items the tutor wrote for a module (ids "<module>/tutor-<n>"), kept so they can be retried later. */
export function customItems(moduleId: string): PracticeItem[] {
  return (db.prepare('SELECT item FROM practice_custom WHERE module = ? ORDER BY created_at').all(moduleId) as { item: string }[]).map((r) => JSON.parse(r.item));
}
export function addCustomItem(track: string, moduleId: string, item: Omit<PracticeItem, 'id'>): PracticeItem {
  const n = (db.prepare('SELECT COUNT(*) AS n FROM practice_custom WHERE module = ?').get(moduleId) as { n: number }).n;
  const full = { ...item, id: `${moduleId}/tutor-${n + 1}` } as PracticeItem;
  db.prepare('INSERT INTO practice_custom (id, track, module, item) VALUES (?, ?, ?, ?)').run(full.id, track, moduleId, JSON.stringify(full));
  return full;
}
// Levels the learner chose to skip to (an experienced learner jumps past the easy rungs).
db.exec(`CREATE TABLE IF NOT EXISTS level_unlocks (module TEXT PRIMARY KEY, level INTEGER NOT NULL)`);
export const unlockedLevel = (moduleId: string) => (db.prepare('SELECT level FROM level_unlocks WHERE module = ?').get(moduleId) as { level: number } | undefined)?.level ?? 1;
export function setUnlockedLevel(moduleId: string, level: number) {
  if (level <= 1) db.prepare('DELETE FROM level_unlocks WHERE module = ?').run(moduleId);
  else db.prepare('INSERT INTO level_unlocks (module, level) VALUES (?, ?) ON CONFLICT(module) DO UPDATE SET level = excluded.level').run(moduleId, level);
}

// "How sure are you?" on hard items: 1 sure, 0 guessing, NULL not asked.
if (!(db.prepare("SELECT COUNT(*) AS n FROM pragma_table_info('practice_attempts') WHERE name = 'sure'").get() as { n: number }).n)
  db.exec('ALTER TABLE practice_attempts ADD COLUMN sure INTEGER');

export const allItems = (m: ModuleDef) => [...m.items, ...customItems(m.id)];

export const MASTERY = { window: 20, accuracy: 0.85 };
/** Delayed check: a module counts as mastered only when it still goes right days later, in mixed practice. */
export const DELAYED = { days: 3, window: 10, accuracy: 0.8 };

export interface ModuleStats {
  module: string;
  attempts: number;
  correct: number;
  done: number; // distinct items answered correctly at least once
  target: number;
  recent: number | null; // accuracy over the last MASTERY.window attempts
  mastered: boolean;
  learned: boolean; // every item right at target accuracy; mastered once the delayed check passes too
  check: { due: string; done: number; recent: number | null; passed: boolean };
  level: number; // current rung of the ladder (the lowest available level not yet passed)
  levels: LevelStats[];
}
export interface LevelStats {
  level: number;
  name: string;
  about: string;
  items: number; // hand-written items at this level (generators add endless more)
  drills: boolean; // generators feed this level
  attempts: number;
  recent: number | null; // accuracy over the last LEVEL_PASS.window attempts at this level
  passed: boolean;
  skipped?: boolean; // below the level the learner jumped to, not passed
}

/** Ladder state for a module from its attempt rows. */
export function ladder(m: ModuleDef, rows: { item_id: string; correct: number }[]) {
  const items = allItems(m);
  const byId = new Map(items.map((i) => [i.id, i]));
  const genLevels = new Set(m.generators.map((g) => GEN_LEVEL[g.type] ?? 2));
  const levels: LevelStats[] = LEVELS.map((L) => {
    const at = rows.filter((r) => levelOfId(r.item_id, byId) === L.level);
    const last = at.slice(-LEVEL_PASS.window);
    const recent = last.length ? last.filter((r) => r.correct).length / last.length : null;
    const nItems = items.filter((i) => levelOf(i) === L.level).length;
    const drills = genLevels.has(L.level);
    // A level with only a few written items and no drills passes once each was answered right.
    const need = drills ? LEVEL_PASS.minAttempts : Math.min(LEVEL_PASS.minAttempts, nItems);
    const passed = at.length >= need && (recent ?? 0) >= LEVEL_PASS.accuracy;
    return { level: L.level, name: L.name, about: L.about, items: nItems, drills, attempts: at.length, recent, passed };
  });
  const unlocked = unlockedLevel(m.id);
  for (const l of levels) if (l.level < unlocked && !l.passed) l.skipped = true;
  const avail = levels.filter((l) => l.items || l.drills);
  const level = (avail.find((l) => !l.passed && !l.skipped) ?? avail[avail.length - 1] ?? levels[0]).level;
  return { level, levels };
}

export function moduleStats(m: ModuleDef): ModuleStats {
  const rows = db.prepare('SELECT item_id, correct, created_at FROM practice_attempts WHERE module = ? ORDER BY id').all(m.id) as { item_id: string; correct: number; created_at: string }[];
  // Progress. A module with a fixed bank (no live generators) counts distinct items answered right,
  // out of all its items: "Practice 37/100". Older generator-fed modules keep the per-day count, where
  // a hand-written item answered right on another day (spaced repetition) also moves the bar.
  const fixed = !m.generators.length;
  const done = fixed
    ? new Set(rows.filter((r) => r.correct).map((r) => r.item_id)).size
    : new Set(rows.filter((r) => r.correct).map((r) => (r.item_id.startsWith('gen:') ? r.item_id : `${r.item_id}@${r.created_at.slice(0, 10)}`))).size;
  const target = fixed ? Math.max(1, allItems(m).length) : m.target;
  const last = rows.slice(-MASTERY.window);
  const recent = last.length ? last.filter((r) => r.correct).length / last.length : null;
  const learned = done >= target && (recent ?? 0) >= MASTERY.accuracy;
  const check = delayedCheck(rows);
  return {
    module: m.id,
    attempts: rows.length,
    correct: rows.filter((r) => r.correct).length,
    done,
    target,
    recent,
    learned,
    check,
    mastered: learned && check.passed,
    ...ladder(m, rows),
  };
}

/** Answers given at least DELAYED.days after the module's first practice: the last DELAYED.window must be mostly right. */
export function delayedCheck(rows: { correct: number; created_at: string }[]) {
  const first = rows[0] ? Date.parse(rows[0].created_at) : Date.now();
  const dueMs = first + DELAYED.days * 86400000;
  const after = rows.filter((r) => Date.parse(r.created_at) >= dueMs).slice(-DELAYED.window);
  const recent = after.length ? after.filter((r) => r.correct).length / after.length : null;
  return { due: new Date(dueMs).toISOString().slice(0, 10), done: after.length, recent, passed: after.length >= DELAYED.window && (recent ?? 0) >= DELAYED.accuracy };
}

/** Rebuild an item from its id: hand-written ids are "<module>/<id>", generated ones "gen:<type>:<seed>". */
export function itemById(track: string, moduleId: string, itemId: string): PracticeItem | undefined {
  if (itemId.startsWith('gen:')) {
    const [, type, seed] = itemId.split(':');
    try {
      return generate(type, Number(seed));
    } catch {
      return undefined;
    }
  }
  const m = findModule(track, moduleId)?.module;
  return m ? allItems(m).find((i) => i.id === itemId) : undefined;
}

/** What the browser may see: no answers, regexes or rubrics. */
export function publicItem(it: PracticeItem) {
  return {
    id: it.id,
    type: it.type,
    prompt: it.prompt,
    options: it.options,
    lefts: it.lefts,
    kind: it.kind,
    hints: it.hints,
    lab: it.lab,
    task: it.task,
    level: levelOf(it),
    checks: it.checks?.map((c) => ({ node: c.node, label: c.label })),
    shape: it.shape,
    step: it.step,
    of: it.of,
    // "How sure are you?" on level 3-4 auto-graded items: confident misses come back first.
    askSure: levelOf(it) >= 3 && ['mcq', 'multi', 'match', 'order', 'short'].includes(it.type),
  };
}
export type PublicItem = ReturnType<typeof publicItem>;

/**
 * Next item: first a retry of something missed (after a few other items), then unseen hand-written
 * items (lab tasks spread through them), then fresh generated variants. A missed generated item is
 * retried as a new variant of the same kind.
 */
/** Items that differ only in their numbers (addresses, masks, counts) belong to one family. */
export function familyOf(it: PracticeItem): string {
  const src = (it as { source?: string }).source;
  const skel = it.prompt
    .toLowerCase()
    .replace(/[0-9a-f]{1,4}(:[0-9a-f]{0,4}){2,}(\/\d+)?/g, '#') // IPv6
    .replace(/\d+(\.\d+){0,3}(\/\d+)?/g, '#')
    .replace(/\b(fa|gi|g|f|s|eth)#(\/#)*/g, 'if#')
    .replace(/[`*_]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 90);
  return `${src ?? ''}|${skel}`;
}

export function nextItem(track: string, m: ModuleDef, seed = Date.now(), exclude?: string): PracticeItem | undefined {
  const items = allItems(m);
  const rows = db.prepare('SELECT item_id, correct, sure FROM practice_attempts WHERE module = ? ORDER BY id').all(m.id) as { item_id: string; correct: number; sure: number | null }[];
  const lastIdx = new Map<string, number>();
  const everRight = new Set<string>();
  rows.forEach((r, i) => {
    lastIdx.set(r.item_id, i);
    if (r.correct) everRight.add(r.item_id);
  });
  const lastOutcome = new Map<string, number>();
  for (const r of rows) lastOutcome.set(r.item_id, r.correct);
  const n = rows.length;
  const justAsked = rows.length ? rows[rows.length - 1].item_id : undefined;

  // 0. A multi-step item: the next step follows the one just answered.
  const prev = justAsked ? items.find((x) => x.id === justAsked) : undefined;
  if (prev?.chain && prev.step && prev.of && prev.step < prev.of) {
    const nextStep = items.find((x) => x.chain === prev.chain && x.step === prev.step! + 1);
    if (nextStep && nextStep.id !== exclude) return nextStep;
  }
  const byConcept = (it?: PracticeItem) => (it?.concept ? `concept:${it.concept}` : undefined);

  // 1. Retry a miss once at least 3 other items have come in between. A generated miss is settled
  //    by any later right answer of the same kind; an item missed 3 times is left to the tutor.
  const itemOf = new Map(items.map((x) => [x.id, x]));
  const typeOf = (id: string) => (id.startsWith('gen:') ? id.split(':')[1] : byConcept(itemOf.get(id)) ?? id);
  const lastRightOfType = new Map<string, number>();
  rows.forEach((r, i) => r.correct && lastRightOfType.set(typeOf(r.item_id), i));
  const misses = new Map<string, number>();
  for (const r of rows) if (!r.correct) misses.set(r.item_id, (misses.get(r.item_id) ?? 0) + 1);
  const missed = [...lastOutcome]
    .filter(([id, ok]) => !ok && n - 1 - lastIdx.get(id)! >= 3)
    .filter(([id]) => (lastRightOfType.get(typeOf(id)) ?? -1) < lastIdx.get(id)!)
    .filter(([id]) => (misses.get(id) ?? 0) < 3)
    .filter(([id]) => id !== exclude)
    .map(([id]) => id);
  // Misses the learner was sure about come back first.
  const sureMiss = new Set(rows.filter((r) => !r.correct && r.sure === 1).map((r) => r.item_id));
  missed.sort((a, b) => Number(sureMiss.has(b)) - Number(sureMiss.has(a)));
  if (missed.length) {
    const id = missed[0];
    if (id.startsWith('gen:')) return generate(id.split(':')[1], seed);
    const it = items.find((x) => x.id === id);
    // Come back in another form: an unseen item on the same concept, preferably another shape.
    if (it?.concept) {
      const alt = items
        .filter((x) => x.concept === it.concept && !lastIdx.has(x.id) && x.id !== exclude && (!x.chain || x.step === 1))
        .sort((a, b) => Number(a.shape === it.shape) - Number(b.shape === it.shape));
      if (alt.length) return alt[0];
    }
    if (it) return it.chain && it.step !== 1 ? items.find((x) => x.chain === it.chain && x.step === 1) ?? it : it;
  }
  // 2-4 follow the ladder: work at the current level, with lower levels as occasional review.
  const { level: cur, levels: lvls } = ladder(m, rows);
  const lv = (it: PracticeItem) => levelOf(it);
  const gens = (pred: (l: number) => boolean) => m.generators.filter((g) => pred(GEN_LEVEL[g.type] ?? 2));
  const pickGen = (pool: ModuleDef['generators']) => {
    const total = pool.reduce((a, g) => a + (g.weight ?? 1), 0);
    let x = ((seed % 1000) / 1000) * total;
    for (const g of pool) {
      x -= g.weight ?? 1;
      if (x < 0) return generate(g.type, seed);
    }
    return generate(pool[0].type, seed);
  };
  // About 1 in 5 is review from lower levels, once a few items at this level are in (not right after a skip).
  const review = cur > 1 && (lvls.find((l) => l.level === cur)?.attempts ?? 0) >= 3 && Math.floor(seed / 1000) % 5 === 0;
  if (review) {
    const low = gens((l) => l < cur);
    if (low.length) return pickGen(low);
    const seenLow = items.filter((x) => lv(x) < cur && x.id !== justAsked && x.id !== exclude);
    if (seenLow.length) return seenLow.sort((a, b) => (lastIdx.get(a.id) ?? -1) - (lastIdx.get(b.id) ?? -1))[0];
  }
  // 2. Unseen hand-written items up to the current level, easiest first. Lab tasks come every ~5th.
  // Levels the learner skipped are not served as new work (they still come back as review above).
  const floor = Math.min(unlockedLevel(m.id), cur);
  // Stored generator output comes in families that differ only in numbers: spread them out. Prefer families
  // answered right least often, and never the family of one of the last 3 questions while another is left.
  const byId = new Map(items.map((x) => [x.id, x]));
  const famRight = new Map<string, number>();
  for (const r of rows) {
    const it = byId.get(r.item_id);
    if (it && r.correct) famRight.set(familyOf(it), (famRight.get(familyOf(it)) ?? 0) + 1);
  }
  const recentFam = new Set(rows.slice(-3).map((r) => byId.get(r.item_id)).filter((x): x is PracticeItem => !!x).map(familyOf));
  const unseen = items
    .filter((x) => !lastIdx.has(x.id) && x.id !== exclude && lv(x) <= cur && lv(x) >= floor && (!x.chain || x.step === 1 || lastIdx.has(`${x.chain}.${x.step! - 1}`)))
    .map((x, i) => ({ x, i, fam: famRight.get(familyOf(x)) ?? 0 }))
    .sort((a, b) => lv(a.x) - lv(b.x) || Math.min(a.fam, 2) - Math.min(b.fam, 2) || a.i - b.i)
    .map((e) => e.x);
  const freshFirst = (list: PracticeItem[]) => {
    const k = list.findIndex((x) => !recentFam.has(familyOf(x)));
    return k > 0 ? [list[k], ...list.slice(0, k), ...list.slice(k + 1)] : list;
  };
  const unseenLab = unseen.filter((x) => x.type === 'lab');
  const unseenOther = freshFirst(unseen.filter((x) => x.type !== 'lab'));
  const atCur = gens((l) => l === cur);
  if (unseenLab.length && (n % 5 === 4 || !unseenOther.length)) return unseenLab[0];
  if (unseenOther.length && (lv(unseenOther[0]) < cur || !atCur.length || n % 2 === 0)) return unseenOther[0];
  // 3. Generated variants at the current level, else at any unlocked level.
  if (atCur.length) return pickGen(atCur);
  const upTo = gens((l) => l <= cur && l >= floor);
  const anyUpTo = gens((l) => l <= cur);
  if (upTo.length) return pickGen(upTo);
  if (anyUpTo.length && !unseenOther.length) return pickGen(anyUpTo);
  if (unseenOther.length) return unseenOther[0];
  // 4. Written items up to the current level: least recently answered, not the one just asked.
  const atFloor = items.filter((x) => x.id !== justAsked && x.id !== exclude && lv(x) <= cur && lv(x) >= floor);
  const pool = atFloor.length ? atFloor : items.filter((x) => x.id !== justAsked && x.id !== exclude && lv(x) <= cur);
  const any = pool.length ? pool : items.filter((x) => x.id !== justAsked && x.id !== exclude);
  if (!any.length && m.generators.length) return pickGen(m.generators);
  return any.sort((a, b) => (lastIdx.get(a.id) ?? -1) - (lastIdx.get(b.id) ?? -1))[0] ?? items[0];
}

export function recordAttempt(track: string, moduleId: string, itemId: string, answer: string, correct: boolean, sure?: boolean) {
  db.prepare('INSERT INTO practice_attempts (track, module, item_id, answer, correct, sure) VALUES (?, ?, ?, ?, ?, ?)').run(track, moduleId, itemId, answer.slice(0, 2000), correct ? 1 : 0, sure === undefined ? null : sure ? 1 : 0);
}

export function recentMisses(moduleId: string, limit = 5) {
  return db.prepare('SELECT item_id, answer, created_at, sure FROM practice_attempts WHERE module = ? AND correct = 0 ORDER BY sure DESC, id DESC LIMIT ?').all(moduleId, limit) as { item_id: string; answer: string; created_at: string; sure: number | null }[];
}

export { checkAnswer };
