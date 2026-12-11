import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fsrs, createEmptyCard, Rating, type Card, type Grade } from 'ts-fsrs';
import { emptyPane, type ChatMessage, type Concept, type PaneState } from './types.js';

const dataDir = process.env.LABPANE_DATA ?? path.resolve('data');
mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(path.join(dataDir, 'labpane.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    track TEXT NOT NULL,
    claude_session_id TEXT,
    pane TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS messages_session ON messages(session_id, id);
  CREATE TABLE IF NOT EXISTS concepts (
    id TEXT PRIMARY KEY,
    track TEXT NOT NULL,
    name TEXT NOT NULL,
    status TEXT NOT NULL,
    evidence TEXT,
    prereqs TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

const messageCols = new Set((db.prepare('PRAGMA table_info(messages)').all() as any[]).map((c) => c.name));
if (!messageCols.has('meta')) db.exec('ALTER TABLE messages ADD COLUMN meta TEXT');
const sessionCols = new Set((db.prepare('PRAGMA table_info(sessions)').all() as any[]).map((c) => c.name));
if (!sessionCols.has('module')) db.exec('ALTER TABLE sessions ADD COLUMN module TEXT');

// Columns added after v1. SQLite has no ADD COLUMN IF NOT EXISTS, so check first.
const conceptCols = new Set((db.prepare('PRAGMA table_info(concepts)').all() as any[]).map((c) => c.name));
for (const [name, def] of [
  ['kind', "TEXT NOT NULL DEFAULT 'model'"],
  ['attempts', 'INTEGER NOT NULL DEFAULT 0'],
  ['correct', 'INTEGER NOT NULL DEFAULT 0'],
  ['card', 'TEXT'], // FSRS card state (JSON)
  ['due', 'TEXT'],
  ['reps', 'INTEGER NOT NULL DEFAULT 0'],
] as const) {
  if (!conceptCols.has(name)) db.exec(`ALTER TABLE concepts ADD COLUMN ${name} ${def}`);
}

export interface SessionRow {
  id: string;
  title: string;
  track: string;
  claude_session_id: string | null;
  module: string | null;
  pane: string;
  created_at: string;
  updated_at: string;
}

export function listSessions() {
  return db.prepare('SELECT id, title, track, module, created_at, updated_at FROM sessions ORDER BY updated_at DESC').all() as unknown as Omit<SessionRow, 'pane' | 'claude_session_id'>[];
}

export function getSession(id: string) {
  return db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as unknown as SessionRow | undefined;
}

export function createSession(id: string, title: string, track: string, module?: string, pane: PaneState = emptyPane()) {
  db.prepare('INSERT INTO sessions (id, title, track, pane, module) VALUES (?, ?, ?, ?, ?)').run(id, title, track, JSON.stringify(pane), module ?? null);
  return getSession(id)!;
}

export function deleteSession(id: string) {
  db.prepare('DELETE FROM messages WHERE session_id = ?').run(id);
  db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
}

export function renameSession(id: string, title: string) {
  db.prepare("UPDATE sessions SET title = ?, updated_at = datetime('now') WHERE id = ?").run(title, id);
}

export function setClaudeSession(id: string, claudeSessionId: string) {
  db.prepare("UPDATE sessions SET claude_session_id = ?, updated_at = datetime('now') WHERE id = ?").run(claudeSessionId, id);
}

export function getPane(id: string): PaneState {
  const row = getSession(id);
  return row ? (JSON.parse(row.pane) as PaneState) : emptyPane();
}

export function savePane(id: string, pane: PaneState) {
  db.prepare("UPDATE sessions SET pane = ?, updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(pane), id);
}

export function addMessage(sessionId: string, role: ChatMessage['role'], text: string, meta?: unknown) {
  db.prepare('INSERT INTO messages (session_id, role, text, meta) VALUES (?, ?, ?, ?)').run(sessionId, role, text, meta ? JSON.stringify(meta) : null);
  db.prepare("UPDATE sessions SET updated_at = datetime('now') WHERE id = ?").run(sessionId);
}

export function getMessages(sessionId: string): ChatMessage[] {
  return (db.prepare('SELECT id, role, text, created_at, meta FROM messages WHERE session_id = ? ORDER BY id').all(sessionId) as any[]).map((r) => ({
    id: r.id,
    role: r.role,
    text: r.text,
    createdAt: r.created_at,
    ...(r.meta ? { meta: JSON.parse(r.meta) } : {}),
  }));
}

export function listConcepts(track?: string): Concept[] {
  const rows = (track
    ? db.prepare('SELECT * FROM concepts WHERE track = ? ORDER BY name').all(track)
    : db.prepare('SELECT * FROM concepts ORDER BY track, name').all()) as any[];
  return rows.map((r) => ({
    id: r.id,
    track: r.track,
    name: r.name,
    status: r.status,
    evidence: r.evidence ?? undefined,
    prereqs: JSON.parse(r.prereqs),
    updatedAt: r.updated_at,
    kind: r.kind,
    attempts: r.attempts,
    correct: r.correct,
    due: r.due ?? undefined,
    reps: r.reps,
  }));
}

export function getConcept(id: string) {
  return listConcepts().find((c) => c.id === id);
}

export function upsertConcept(c: { id: string; track: string; name: string; status: Concept['status']; evidence?: string; prereqs: string[]; kind?: Concept['kind'] }) {
  db.prepare(
    `INSERT INTO concepts (id, track, name, status, evidence, prereqs, kind) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, status = excluded.status,
       evidence = COALESCE(excluded.evidence, concepts.evidence),
       prereqs = excluded.prereqs, kind = COALESCE(?, concepts.kind), updated_at = datetime('now')`,
  ).run(c.id, c.track, c.name, c.status, c.evidence ?? null, JSON.stringify(c.prereqs), c.kind ?? 'model', c.kind ?? null);
}

// Spaced review with FSRS (the scheduler modern Anki uses).
// Day-level intervals only: a tutor session is not a flashcard app, so no 1-minute or 10-minute learning steps.
const scheduler = fsrs({ enable_fuzz: true, enable_short_term: false });
const ratings = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy } as const;
export type RecallGrade = keyof typeof ratings;

/** Records one graded recall of a concept and schedules its next review. */
export function gradeRecall(id: string, grade: RecallGrade, now = new Date()) {
  const row = db.prepare('SELECT card FROM concepts WHERE id = ?').get(id) as { card: string | null } | undefined;
  if (!row) return undefined;
  const card: Card = row.card ? (JSON.parse(row.card) as Card) : createEmptyCard(now);
  const next = scheduler.next(card, now, ratings[grade] as Grade).card;
  const ok = grade !== 'again';
  db.prepare(
    `UPDATE concepts SET card = ?, due = ?, reps = reps + 1, attempts = attempts + 1, correct = correct + ?,
       status = CASE WHEN ? = 0 AND status = 'solid' THEN 'shaky' ELSE status END, updated_at = datetime('now') WHERE id = ?`,
  ).run(JSON.stringify(next), new Date(next.due).toISOString(), ok ? 1 : 0, ok ? 1 : 0, id);
  return getConcept(id);
}

export function dueConcepts(track: string, now = new Date()) {
  return listConcepts(track).filter((c) => c.due && new Date(c.due) <= now);
}
