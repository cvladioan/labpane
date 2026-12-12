// Flashcards: short recall cards per module, scheduled with FSRS (the scheduler modern Anki uses).
// Deck files: content/<track>/flashcards/<module-id>.txt, one card per line: "front :: back".
// Lines starting with # are comments. A card's id is a hash of its front, so fixing a back keeps its history.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fsrs, createEmptyCard, Rating, State, type Card, type Grade } from 'ts-fsrs';
import { db } from '../db.js';
import { loadCourse } from './course.js';

db.exec(`CREATE TABLE IF NOT EXISTS flashcards (
  id TEXT PRIMARY KEY,
  track TEXT NOT NULL,
  module TEXT NOT NULL,
  card TEXT NOT NULL,
  due TEXT NOT NULL,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  introduced_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS flashcards_due ON flashcards(track, due);
CREATE TABLE IF NOT EXISTS flashcard_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id TEXT NOT NULL,
  grade TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);`);

export interface Flashcard {
  id: string;
  module: string;
  moduleTitle: string;
  front: string;
  back: string;
}
export interface FlashState extends Flashcard {
  isNew: boolean;
  due?: string;
  reps: number;
  lapses: number;
}

// Short learning steps here (unlike the concept reviews): a missed card comes back in the same sitting.
const scheduler = fsrs({ enable_fuzz: true, enable_short_term: true });
const ratings = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy } as const;
export type FlashGrade = keyof typeof ratings;
export const NEW_PER_DAY = 20;

const contentDir = () => process.env.LABPANE_CONTENT ?? path.resolve('content');
const cache = new Map<string, Flashcard[]>();

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h.toString(36);
}

export function parseDeck(text: string, module: string, moduleTitle = module): Flashcard[] {
  const out: Flashcard[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf(' :: ');
    if (i < 0) continue;
    const front = line.slice(0, i).trim();
    const back = line.slice(i + 4).trim().replace(/\\n/g, '\n');
    if (front && back) out.push({ id: `${module}/fc-${hash(front)}`, module, moduleTitle, front, back });
  }
  return out;
}

/** All cards of a track, in course order (chapter, then module). */
export function allCards(track: string): Flashcard[] {
  if (cache.has(track)) return cache.get(track)!;
  const dir = path.join(contentDir(), track, 'flashcards');
  const course = loadCourse(track);
  const out: Flashcard[] = [];
  if (existsSync(dir) && course) {
    const files = new Set(readdirSync(dir));
    for (const m of course.chapters.flatMap((c) => c.modules)) {
      if (files.has(`${m.id}.txt`)) out.push(...parseDeck(readFileSync(path.join(dir, `${m.id}.txt`), 'utf8'), m.id, m.title));
    }
  }
  cache.set(track, out);
  return out;
}

interface Row { id: string; card: string; due: string; reps: number; lapses: number; introduced_at: string }
const rowsFor = (track: string) => new Map((db.prepare('SELECT id, card, due, reps, lapses, introduced_at FROM flashcards WHERE track = ?').all(track) as unknown as Row[]).map((r) => [r.id, r]));
const today = (now: Date) => now.toISOString().slice(0, 10);

/** Modules the learner has worked on (practice or a module session), so new cards follow what was studied. */
function startedModules(): Set<string> {
  const a = db.prepare('SELECT DISTINCT module FROM practice_attempts').all() as { module: string }[];
  const b = db.prepare('SELECT DISTINCT module FROM sessions WHERE module IS NOT NULL').all() as { module: string }[];
  return new Set([...a, ...b].map((r) => r.module));
}

/**
 * The cards to study now: every review that is due, then new cards up to the daily limit.
 * New cards come from modules already studied first, in course order. With `module`, only that module
 * (and the daily new limit does not apply, so a module's deck can be learnt right after reading it).
 */
export function studyQueue(track: string, opts: { module?: string; now?: Date; newLimit?: number } = {}) {
  const now = opts.now ?? new Date();
  const cards = allCards(track).filter((c) => !opts.module || c.module === opts.module);
  const rows = rowsFor(track);
  const due: FlashState[] = [];
  const fresh: FlashState[] = [];
  for (const c of cards) {
    const r = rows.get(c.id);
    if (r) {
      if (new Date(r.due) <= now) due.push({ ...c, isNew: false, due: r.due, reps: r.reps, lapses: r.lapses });
    } else fresh.push({ ...c, isNew: true, reps: 0, lapses: 0 });
  }
  due.sort((a, b) => a.due!.localeCompare(b.due!));
  const introducedToday = [...rows.values()].filter((r) => r.introduced_at.slice(0, 10) === today(now)).length;
  const limit = opts.module ? (opts.newLimit ?? 1000) : Math.max(0, (opts.newLimit ?? NEW_PER_DAY) - introducedToday);
  const started = startedModules();
  const ordered = opts.module ? fresh : [...fresh.filter((c) => started.has(c.module)), ...fresh.filter((c) => !started.has(c.module))];
  return { due, new: ordered.slice(0, limit), stats: stats(track, now) };
}

export function stats(track: string, now = new Date()) {
  const cards = allCards(track);
  const rows = rowsFor(track);
  const known = new Set(cards.map((c) => c.id));
  let due = 0, learned = 0, mature = 0;
  for (const r of rows.values()) {
    if (!known.has(r.id)) continue;
    learned++;
    if (new Date(r.due) <= now) due++;
    const card = JSON.parse(r.card) as Card;
    if (card.state === State.Review && card.scheduled_days >= 21) mature++;
  }
  const t = today(now);
  const log = db.prepare("SELECT grade, COUNT(*) AS n FROM flashcard_log WHERE substr(created_at,1,10) = ? GROUP BY grade").all(t) as { grade: string; n: number }[];
  const reviewedToday = log.reduce((a, r) => a + r.n, 0);
  const againToday = log.find((r) => r.grade === 'again')?.n ?? 0;
  const introducedToday = [...rows.values()].filter((r) => r.introduced_at.slice(0, 10) === t).length;
  const perModule: Record<string, { total: number; learned: number }> = {};
  for (const c of cards) {
    const p = (perModule[c.module] ??= { total: 0, learned: 0 });
    p.total++;
    if (rows.has(c.id)) p.learned++;
  }
  return {
    total: cards.length, learned, mature, due, reviewedToday, againToday,
    newToday: introducedToday, newLeftToday: Math.max(0, NEW_PER_DAY - introducedToday), perModule,
  };
}

/** Grades one card and schedules it. Returns the next due time and the interval, for the UI. */
export function gradeCard(track: string, id: string, grade: FlashGrade, now = new Date()) {
  const card = allCards(track).find((c) => c.id === id);
  if (!card || !(grade in ratings)) return undefined;
  const row = db.prepare('SELECT card FROM flashcards WHERE id = ?').get(id) as { card: string } | undefined;
  const prev: Card = row ? (JSON.parse(row.card) as Card) : createEmptyCard(now);
  const next = scheduler.next(prev, now, ratings[grade] as Grade).card;
  const dueIso = new Date(next.due).toISOString();
  db.prepare(
    `INSERT INTO flashcards (id, track, module, card, due, reps, lapses) VALUES (?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT(id) DO UPDATE SET card = excluded.card, due = excluded.due, reps = reps + 1,
       lapses = lapses + excluded.lapses, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
  ).run(id, track, card.module, JSON.stringify(next), dueIso, grade === 'again' && row ? 1 : 0);
  db.prepare('INSERT INTO flashcard_log (card_id, grade) VALUES (?, ?)').run(id, grade);
  return { id, due: dueIso, intervalDays: (new Date(next.due).getTime() - now.getTime()) / 86400000, stats: stats(track, now) };
}

/** What each grade would schedule, shown on the buttons ("10m", "3d"). */
export function previewIntervals(track: string, id: string, now = new Date()) {
  const row = db.prepare('SELECT card FROM flashcards WHERE id = ?').get(id) as { card: string } | undefined;
  const prev: Card = row ? (JSON.parse(row.card) as Card) : createEmptyCard(now);
  const rec = scheduler.repeat(prev, now);
  const fmt = (d: Date) => {
    const m = (d.getTime() - now.getTime()) / 60000;
    if (m < 60) return `${Math.max(1, Math.round(m))}m`;
    if (m < 1440) return `${Math.round(m / 60)}h`;
    const days = m / 1440;
    return days < 30 ? `${Math.round(days)}d` : days < 365 ? `${Math.round(days / 30)}mo` : `${(days / 365).toFixed(1)}y`;
  };
  return Object.fromEntries((Object.keys(ratings) as FlashGrade[]).map((g) => [g, fmt(new Date(rec[ratings[g] as Grade].card.due))]));
}
