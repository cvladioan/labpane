// One module's progress, for the module's Progress tab: the level ladder, labs, weak items,
// flashcards and the last 14 days. The whole-exam readiness view lives in readiness.ts.
import { db } from '../db.js';
import { findModule, loadCourse } from './course.js';
import { allItems, moduleStats } from './engine.js';
import { allCards } from './flashcards.js';
import { levelOf } from './levels.js';

const DAY = 86_400_000;
const firstLine = (md: string) =>
  (md.split('\n').find((l) => l.trim()) ?? md)
    .replace(/[`*_#>]/g, '')
    .trim()
    .slice(0, 140);

export interface WeakItem {
  id: string;
  prompt: string;
  level: number;
  type: string;
  wrong: number;
  right: number;
  lastCorrect: boolean;
}

export function moduleProgress(track: string, moduleId: string, now = new Date()) {
  const found = findModule(track, moduleId);
  if (!found) return null;
  const m = found.module;
  const stats = moduleStats(m);
  const rows = db
    .prepare('SELECT item_id, correct, created_at FROM practice_attempts WHERE module = ? ORDER BY id')
    .all(m.id) as { item_id: string; correct: number; created_at: string }[];
  const items = allItems(m);
  const byId = new Map(items.map((i) => [i.id, i]));

  // Labs: tasks done (passed at least once) out of all lab tasks.
  const labItems = items.filter((i) => i.type === 'lab' && (i.lab ?? m.lab));
  const right = new Set(rows.filter((r) => r.correct).map((r) => r.item_id));
  const tried = new Set(rows.map((r) => r.item_id));
  const labs = { total: labItems.length, done: labItems.filter((i) => right.has(i.id)).length, tried: labItems.filter((i) => tried.has(i.id) && !right.has(i.id)).length };

  // Weak items: written items whose latest answer was wrong, or wrong more often than right.
  const per = new Map<string, { wrong: number; right: number; last: boolean; at: number }>();
  rows.forEach((r, k) => {
    if (!byId.has(r.item_id)) return;
    const p = per.get(r.item_id) ?? { wrong: 0, right: 0, last: false, at: 0 };
    if (r.correct) p.right++;
    else p.wrong++;
    p.last = !!r.correct;
    p.at = k;
    per.set(r.item_id, p);
  });
  const weak: WeakItem[] = [...per.entries()]
    .filter(([, p]) => !p.last || p.wrong > p.right)
    .sort((a, b) => Number(a[1].last) - Number(b[1].last) || b[1].wrong - a[1].wrong || b[1].at - a[1].at)
    .slice(0, 6)
    .map(([id, p]) => {
      const it = byId.get(id)!;
      return { id, prompt: firstLine(it.prompt), level: levelOf(it), type: it.type, wrong: p.wrong, right: p.right, lastCorrect: p.last };
    });

  // Last 14 days of practice in this module (UTC days, like the rest of the stats).
  const days: { date: string; attempts: number; correct: number }[] = [];
  for (let k = 13; k >= 0; k--) days.push({ date: new Date(now.getTime() - k * DAY).toISOString().slice(0, 10), attempts: 0, correct: 0 });
  const dayIdx = new Map(days.map((d, k) => [d.date, k]));
  for (const r of rows) {
    const k = dayIdx.get(r.created_at.slice(0, 10));
    if (k === undefined) continue;
    days[k].attempts++;
    if (r.correct) days[k].correct++;
  }

  // Flashcards of this module: learned (seen at least once) and due now.
  const deck = allCards(track).filter((c) => c.module === m.id);
  const cardRows = db.prepare('SELECT due, reps FROM flashcards WHERE module = ?').all(m.id) as { due: string; reps: number }[];
  const cards = { total: deck.length, learned: cardRows.filter((c) => c.reps > 0).length, due: cardRows.filter((c) => c.due <= now.toISOString()).length };

  // Accuracy by item type, so "you miss the typed answers" shows up.
  const typeAcc: Record<string, { attempts: number; correct: number }> = {};
  for (const r of rows) {
    const t = r.item_id.startsWith('gen:') ? 'drill' : byId.get(r.item_id)?.type ?? 'other';
    const a = (typeAcc[t] ??= { attempts: 0, correct: 0 });
    a.attempts++;
    if (r.correct) a.correct++;
  }

  // One suggested next step.
  const cur = stats.levels.find((l) => l.level === stats.level);
  let next: { text: string; action: 'practice' | 'lab' | 'weak' | 'cards' | 'read' };
  // The first level that has questions: modules with no recall items start at level 2.
  const first = Math.min(...stats.levels.filter((l) => l.items > 0 || l.drills).map((l) => l.level), stats.level);
  if (!rows.length) next = stats.level > first && cur ? { text: `Start practicing at level ${cur.level}, ${cur.name.toLowerCase()}.`, action: 'practice' } : { text: `Read the lesson, then start practicing at level ${cur?.level ?? 1}.`, action: 'read' };
  else if (weak.some((w) => !w.lastCorrect) && weak.length >= 3) next = { text: `Retry the ${weak.filter((w) => !w.lastCorrect).length} items you got wrong last time.`, action: 'weak' };
  else if (stats.learned && !stats.check.passed)
    next = now.toISOString().slice(0, 10) < stats.check.due
      ? { text: `Learned. Come back from ${stats.check.due} for a mixed check: 10 answers, 80% to master it.`, action: 'cards' }
      : { text: `Mixed check: ${stats.check.done}/10 answers so far, 80% to master this module.`, action: 'practice' };
  else if (labs.total && labs.done < labs.total && stats.level >= 3) next = { text: `Do the next lab task (${labs.done}/${labs.total} done).`, action: 'lab' };
  else if (cards.due >= 5) next = { text: `Review ${cards.due} flashcards due in this module.`, action: 'cards' };
  else next = { text: cur ? `Keep practicing level ${cur.level}, ${cur.name.toLowerCase()}.` : 'Keep practicing.', action: 'practice' };

  return {
    module: m.id,
    title: m.title,
    stats,
    labs,
    weak,
    days,
    cards,
    types: typeAcc,
    next,
    activeDays: days.filter((d) => d.attempts).length,
    lastActive: rows.length ? rows[rows.length - 1].created_at : null,
  };
}

/** Everything done so far, per chapter and module: for the printable study record. */
export function studyRecord(track: string) {
  const c = loadCourse(track);
  const chapters = (c?.chapters ?? []).map((ch) => ({
    title: ch.title,
    modules: ch.modules
      .filter((m) => !m.optional)
      .map((m) => {
        const p = moduleProgress(track, m.id)!;
        return {
          id: m.id,
          title: m.title,
          done: Math.min(p.stats.done, p.stats.target),
          target: p.stats.target,
          recent: p.stats.recent,
          mastered: p.stats.mastered,
          level: p.stats.level,
          labsDone: p.labs.done,
          labsTotal: p.labs.total,
          attempts: p.stats.attempts,
          lastActive: p.lastActive,
        };
      }),
  }));
  return { generatedAt: new Date().toISOString(), chapters };
}
