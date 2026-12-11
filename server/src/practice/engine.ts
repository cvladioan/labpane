// Practice engine: picks the next item for a module, checks answers, keeps per-module progress.
import { db } from '../db.js';
import { findModule, type ModuleDef } from './course.js';
import { generate } from './generators.js';
import { checkAnswer } from './check.js';
import type { PracticeItem } from './types.js';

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
export const allItems = (m: ModuleDef) => [...m.items, ...customItems(m.id)];

export const MASTERY = { window: 20, accuracy: 0.85 };

export interface ModuleStats {
  module: string;
  attempts: number;
  correct: number;
  done: number; // distinct items answered correctly at least once
  target: number;
  recent: number | null; // accuracy over the last MASTERY.window attempts
  mastered: boolean;
}

export function moduleStats(m: ModuleDef): ModuleStats {
  const rows = db.prepare('SELECT item_id, correct, created_at FROM practice_attempts WHERE module = ? ORDER BY id').all(m.id) as { item_id: string; correct: number; created_at: string }[];
  // Progress: each generated variant counts once; a hand-written item counts once per day it is
  // answered right, so coming back to it on another day (spaced repetition) also moves the bar.
  const done = new Set(rows.filter((r) => r.correct).map((r) => (r.item_id.startsWith('gen:') ? r.item_id : `${r.item_id}@${r.created_at.slice(0, 10)}`))).size;
  const last = rows.slice(-MASTERY.window);
  const recent = last.length ? last.filter((r) => r.correct).length / last.length : null;
  return {
    module: m.id,
    attempts: rows.length,
    correct: rows.filter((r) => r.correct).length,
    done,
    target: m.target,
    recent,
    mastered: done >= m.target && (recent ?? 0) >= MASTERY.accuracy,
  };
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
    kind: it.kind,
    hints: it.hints,
    lab: it.lab,
    checks: it.checks?.map((c) => ({ node: c.node, label: c.label })),
  };
}
export type PublicItem = ReturnType<typeof publicItem>;

/**
 * Next item: first a retry of something missed (after a few other items), then unseen hand-written
 * items (lab tasks spread through them), then fresh generated variants. A missed generated item is
 * retried as a new variant of the same kind.
 */
export function nextItem(track: string, m: ModuleDef, seed = Date.now(), exclude?: string): PracticeItem | undefined {
  const items = allItems(m);
  const rows = db.prepare('SELECT item_id, correct FROM practice_attempts WHERE module = ? ORDER BY id').all(m.id) as { item_id: string; correct: number }[];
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

  // 1. Retry a miss once at least 3 other items have come in between. A generated miss is settled
  //    by any later right answer of the same kind; an item missed 3 times is left to the tutor.
  const typeOf = (id: string) => (id.startsWith('gen:') ? id.split(':')[1] : id);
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
  if (missed.length) {
    const id = missed[0];
    if (id.startsWith('gen:')) return generate(id.split(':')[1], seed);
    const it = items.find((x) => x.id === id);
    if (it) return it;
  }
  // 2. Unseen hand-written items. Lab items wait until a few others were done, then come every ~5th.
  const unseen = items.filter((x) => !lastIdx.has(x.id) && x.id !== exclude);
  const unseenLab = unseen.filter((x) => x.type === 'lab');
  const unseenOther = unseen.filter((x) => x.type !== 'lab');
  if (unseenLab.length && (n % 5 === 4 || !unseenOther.length)) return unseenLab[0];
  if (unseenOther.length) return unseenOther[0];
  // 3. Generated variants, weighted.
  if (m.generators.length) {
    const total = m.generators.reduce((a, g) => a + (g.weight ?? 1), 0);
    let x = (seed % 1000) / 1000 * total;
    for (const g of m.generators) {
      x -= g.weight ?? 1;
      if (x < 0) return generate(g.type, seed);
    }
    return generate(m.generators[0].type, seed);
  }
  // 4. Only hand-written items: least recently answered correctly, not the one just asked.
  const pool = items.filter((x) => x.id !== justAsked && x.id !== exclude);
  return pool.sort((a, b) => (lastIdx.get(a.id) ?? -1) - (lastIdx.get(b.id) ?? -1))[0] ?? items[0];
}

export function recordAttempt(track: string, moduleId: string, itemId: string, answer: string, correct: boolean) {
  db.prepare('INSERT INTO practice_attempts (track, module, item_id, answer, correct) VALUES (?, ?, ?, ?, ?)').run(track, moduleId, itemId, answer.slice(0, 2000), correct ? 1 : 0);
}

export function recentMisses(moduleId: string, limit = 5) {
  return db.prepare('SELECT item_id, answer, created_at FROM practice_attempts WHERE module = ? AND correct = 0 ORDER BY id DESC LIMIT ?').all(moduleId, limit) as { item_id: string; answer: string; created_at: string }[];
}

export { checkAnswer };
