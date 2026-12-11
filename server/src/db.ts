import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { emptyPane, type ChatMessage, type Concept, type PaneState } from './types.js';
import type { ReviewState } from './review.js';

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

// Columns added after v1: add them to existing databases.
const addColumn = (table: string, col: string, def: string) => {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
};
addColumn('concepts', 'recent', "TEXT NOT NULL DEFAULT '[]'");
addColumn('concepts', 'attempts', 'INTEGER NOT NULL DEFAULT 0');
addColumn('concepts', 'interval_days', 'REAL NOT NULL DEFAULT 0');
addColumn('concepts', 'due_at', 'TEXT');
addColumn('sessions', 'secret', 'TEXT'); // the active break-fix fault, never sent to the browser

export interface SessionRow {
  id: string;
  title: string;
  track: string;
  claude_session_id: string | null;
  pane: string;
  created_at: string;
  updated_at: string;
}

export function listSessions() {
  return db.prepare('SELECT id, title, track, created_at, updated_at FROM sessions ORDER BY updated_at DESC').all() as unknown as Omit<SessionRow, 'pane' | 'claude_session_id'>[];
}

export function getSession(id: string) {
  return db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as unknown as SessionRow | undefined;
}

export function createSession(id: string, title: string, track: string) {
  db.prepare('INSERT INTO sessions (id, title, track, pane) VALUES (?, ?, ?, ?)').run(id, title, track, JSON.stringify(emptyPane()));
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

export function addMessage(sessionId: string, role: ChatMessage['role'], text: string) {
  db.prepare('INSERT INTO messages (session_id, role, text) VALUES (?, ?, ?)').run(sessionId, role, text);
  db.prepare("UPDATE sessions SET updated_at = datetime('now') WHERE id = ?").run(sessionId);
}

export function getMessages(sessionId: string): ChatMessage[] {
  return (db.prepare('SELECT id, role, text, created_at FROM messages WHERE session_id = ? ORDER BY id').all(sessionId) as any[]).map((r) => ({
    id: r.id,
    role: r.role,
    text: r.text,
    createdAt: r.created_at,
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
    recent: JSON.parse(r.recent),
    attempts: r.attempts,
    intervalDays: r.interval_days,
    dueAt: r.due_at ?? undefined,
  }));
}

export function getConcept(id: string) {
  return listConcepts().find((c) => c.id === id);
}

export function saveReview(id: string, r: ReviewState) {
  db.prepare('UPDATE concepts SET recent = ?, attempts = ?, interval_days = ?, due_at = ? WHERE id = ?').run(
    JSON.stringify(r.recent),
    r.attempts,
    r.intervalDays,
    r.dueAt ?? null,
    id,
  );
}

export function getSecret(sessionId: string): any {
  const row = db.prepare('SELECT secret FROM sessions WHERE id = ?').get(sessionId) as { secret: string | null } | undefined;
  return row?.secret ? JSON.parse(row.secret) : undefined;
}

export function setSecret(sessionId: string, secret: unknown) {
  db.prepare('UPDATE sessions SET secret = ? WHERE id = ?').run(secret === undefined ? null : JSON.stringify(secret), sessionId);
}

export function upsertConcept(c: Pick<Concept, 'id' | 'track' | 'name' | 'status' | 'evidence' | 'prereqs'>) {
  db.prepare(
    `INSERT INTO concepts (id, track, name, status, evidence, prereqs) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, status = excluded.status,
       evidence = COALESCE(excluded.evidence, concepts.evidence),
       prereqs = excluded.prereqs, updated_at = datetime('now')`,
  ).run(c.id, c.track, c.name, c.status, c.evidence ?? null, JSON.stringify(c.prereqs));
}
