// "Today's practice": one mixed session a day across every module the learner has started.
// Due reviews of hand-written items (spaced by their right-answer streak), a few fresh items from
// started modules, and up to two Build-it drills, interleaved so topics alternate.
// The set is picked from attempts made before today (UTC, like service.ts) and ordered by a seed from
// the date, so a reload shows the same session minus what was answered today.
import { db } from '../db.js';
import { loadCourse, type ModuleDef } from './course.js';
import { allItems, delayedCheck, ladder, publicItem, type PublicItem } from './engine.js';
import { loadDrills } from './buildit.js';
import { levelOf } from './levels.js';
import { rng } from './rng.js';
import type { PracticeItem } from './types.js';

const DAY = 86_400_000;
export const INTERVALS = [0, 1, 3, 7, 21, 60]; // days, by streak of right answers (or drill passes)
const MAX_REVIEWS = 14;
const MAX_ITEMS = 18;
const MAX_DRILLS = 2;
const RETRY_MS = 10 * 60_000;

export type DailyEntry =
  | { kind: 'item'; module: string; moduleTitle: string; item: PublicItem }
  | { kind: 'drill'; module: string; moduleTitle: string; drillId: string };

const hash = (s: string) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
};
const iv = (n: number) => INTERVALS[Math.min(n, INTERVALS.length - 1)] * DAY;

/** Items the daily session can ask: hand-written, not labs (they need the lab). */
// Multi-step items only come in daily practice when they stand alone (the first step carries the exhibit and question).
export const dailyItem = (it: PracticeItem | undefined) => !!it && !it.id.startsWith('gen:') && it.type !== 'lab' && (!it.chain || it.step === 1);

/** Reorders so the same module never comes twice in a row where that can be avoided. */
export function interleave<T extends { module: string }>(xs: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const x of xs) groups.set(x.module, [...(groups.get(x.module) ?? []), x]);
  const rank = new Map([...groups.keys()].map((k, i) => [k, i]));
  const out: T[] = [];
  let prev: string | undefined;
  while (out.length < xs.length) {
    const pick = [...groups].filter(([k, g]) => g.length && k !== prev).sort((a, b) => b[1].length - a[1].length || rank.get(a[0])! - rank.get(b[0])!)[0]
      ?? [...groups].find(([, g]) => g.length)!;
    out.push(pick[1].shift()!);
    prev = pick[0];
  }
  return out;
}

export function buildDaily(track: string, now = Date.now()) {
  const course = loadCourse(track);
  const modules = new Map<string, ModuleDef>((course?.chapters ?? []).flatMap((c) => c.modules).map((m) => [m.id, m]));
  const dayStart = Math.floor(now / DAY) * DAY;
  const r = rng(hash(`${track}:${new Date(now).toISOString().slice(0, 10)}`));

  const rows = db.prepare('SELECT module, item_id, correct, created_at FROM practice_attempts WHERE track = ? ORDER BY id').all(track) as { module: string; item_id: string; correct: number; created_at: string }[];
  const past = rows.filter((x) => Date.parse(x.created_at) < dayStart);
  const today = new Set(rows.filter((x) => Date.parse(x.created_at) >= dayStart).map((x) => x.item_id));
  const started = [...new Set(rows.map((x) => x.module))].filter((id) => modules.has(id));
  // Module order for ties and spreading: shuffled by the date, so different modules lead on different days.
  const order = r.shuffle(started);

  // 1. Due reviews: per item, the streak of right answers from the latest one back.
  const hist = new Map<string, { module: string; results: number[]; last: number }>();
  for (const x of past) {
    const h = hist.get(x.item_id) ?? { module: x.module, results: [], last: 0 };
    h.results.push(x.correct);
    h.last = Date.parse(x.created_at);
    hist.set(x.item_id, h);
  }
  const itemsOf = new Map(started.map((id) => [id, allItems(modules.get(id)!)]));
  const reviews: { module: string; it: PracticeItem; overdue: number }[] = [];
  for (const [id, h] of hist) {
    const it = itemsOf.get(h.module)?.find((i) => i.id === id);
    if (!dailyItem(it)) continue;
    let streak = 0;
    for (let i = h.results.length - 1; i >= 0 && h.results[i]; i--) streak++;
    const overdue = streak ? now - h.last - iv(streak) : now - h.last - RETRY_MS;
    if (overdue >= 0) reviews.push({ module: h.module, it: it!, overdue });
  }
  // Modules waiting for their delayed check (3+ days after first practice) get their reviews first.
  const checkDue = new Set(started.filter((id) => {
    const mine = rows.filter((x) => x.module === id);
    const c = delayedCheck(mine);
    return !c.passed && now >= Date.parse(c.due);
  }));
  reviews.sort((a, b) => Number(checkDue.has(b.module)) - Number(checkDue.has(a.module)) || b.overdue - a.overdue);
  const picked = reviews.slice(0, MAX_REVIEWS);

  // 2. Fresh items from started modules, at or below the module's ladder level, easiest first, round-robin.
  const pools = order.map((id) => {
    const m = modules.get(id)!;
    const { level } = ladder(m, past.filter((x) => x.module === id));
    return itemsOf.get(id)!.filter((it) => dailyItem(it) && !hist.has(it.id) && levelOf(it) <= level).sort((a, b) => levelOf(a) - levelOf(b)).map((it) => ({ module: id, it }));
  });
  const fresh: { module: string; it: PracticeItem }[] = [];
  for (let i = 0; picked.length + fresh.length < MAX_ITEMS && pools.some((p) => i < p.length); i++)
    for (const p of pools) if (i < p.length && picked.length + fresh.length < MAX_ITEMS) fresh.push(p[i]);

  // 3. Build-it drills: due by passes (same intervals); a failed one is due again; at most one new.
  const drillRows = db.prepare('SELECT drill_id, correct, created_at FROM buildit_attempts WHERE track = ? ORDER BY id').all(track) as { drill_id: string; correct: number; created_at: string }[];
  const drillsToday = new Set(drillRows.filter((x) => Date.parse(x.created_at) >= dayStart).map((x) => x.drill_id));
  const drillPast = drillRows.filter((x) => Date.parse(x.created_at) < dayStart);
  const dueDrills: { module: string; id: string; overdue: number }[] = [];
  let newDrill: { module: string; id: string } | undefined;
  for (const mid of order)
    for (const d of loadDrills(track).filter((d) => d.module === mid)) {
      const mine = drillPast.filter((x) => x.drill_id === d.id);
      const passes = mine.filter((x) => x.correct);
      if (!mine.length) newDrill ??= { module: mid, id: d.id };
      else if (!passes.length) dueDrills.push({ module: mid, id: d.id, overdue: now - Date.parse(mine[mine.length - 1].created_at) });
      else {
        const overdue = now - Date.parse(passes[passes.length - 1].created_at) - iv(passes.length);
        if (overdue >= 0) dueDrills.push({ module: mid, id: d.id, overdue });
      }
    }
  dueDrills.sort((a, b) => b.overdue - a.overdue);
  const drills = [...dueDrills.slice(0, MAX_DRILLS), ...(newDrill ? [newDrill] : [])].slice(0, MAX_DRILLS);

  const title = (id: string) => modules.get(id)?.title ?? id;
  const all: DailyEntry[] = interleave([
    ...picked.map((x) => ({ kind: 'item' as const, module: x.module, moduleTitle: title(x.module), item: publicItem(x.it) })),
    ...fresh.map((x) => ({ kind: 'item' as const, module: x.module, moduleTitle: title(x.module), item: publicItem(x.it) })),
    ...drills.map((x) => ({ kind: 'drill' as const, module: x.module, moduleTitle: title(x.module), drillId: x.id })),
  ]);
  const dueIds = new Set(picked.map((x) => x.it.id));
  const entries = all.filter((e) => (e.kind === 'item' ? !today.has(e.item.id) : !drillsToday.has(e.drillId)));
  return {
    entries,
    total: all.length,
    counts: {
      due: entries.filter((e) => e.kind === 'item' && dueIds.has(e.item.id)).length,
      fresh: entries.filter((e) => e.kind === 'item' && !dueIds.has(e.item.id)).length,
      drills: entries.filter((e) => e.kind === 'drill').length,
    },
    newDrill: newDrill?.id,
    nothingStudied: !started.length,
  };
}

/** Sidebar badge: due reviews plus due drills still left today. */
export function dueCount(track: string, now = Date.now()) {
  const d = buildDaily(track, now);
  return d.counts.due + d.entries.filter((e) => e.kind === 'drill' && e.drillId !== d.newDrill).length;
}
