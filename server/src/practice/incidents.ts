// Incidents: SadServers-style tickets at the end of a module. A working lab gets a fault, the learner
// gets only the user's complaint, a clock, up to three hints, and a check that the symptom is gone.
import { db } from '../db.js';
import { incidentDefs, simDeploy, type IncidentDef } from '../sim/labs.js';
import { execLab, getLab, deployLab, setupTask } from '../labs.js';
import { CLUSTER_LAB } from '../k8s/tasks.js';
import type { IncidentPane } from '../types.js';

db.exec(`CREATE TABLE IF NOT EXISTS incident_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident TEXT NOT NULL,
  module TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT,
  outcome TEXT,
  seconds INTEGER,
  hints INTEGER NOT NULL DEFAULT 0,
  checks INTEGER NOT NULL DEFAULT 0,
  stars INTEGER
)`);

export class IncidentError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const LEVEL_ORDER = { easy: 0, medium: 1, hard: 2 } as const;

/** The module's incidents with the learner's record on each. Nothing that gives the fault away. */
export function listIncidents(module: string) {
  const rows = db.prepare('SELECT incident, outcome, seconds, hints, stars FROM incident_runs WHERE module = ? AND finished_at IS NOT NULL').all(module) as { incident: string; outcome: string; seconds: number; hints: number; stars: number }[];
  return [...incidentDefs().values()]
    .filter((i) => i.module === module)
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.minutes - b.minutes)
    .map((i) => {
      const mine = rows.filter((r) => r.incident === i.id);
      const solved = mine.filter((r) => r.outcome === 'solved');
      return {
        id: i.id,
        title: i.title,
        level: i.level,
        minutes: i.minutes,
        ticket: i.ticket,
        hints: i.hints.length,
        attempts: mine.length,
        solved: solved.length > 0,
        best: solved.length ? Math.min(...solved.map((r) => r.seconds)) : null,
        stars: mine.length ? Math.max(...mine.map((r) => r.stars ?? 0)) : null,
      };
    });
}

/** Every module's incident count and how many are solved (for the course menu and progress). */
export function incidentSummary() {
  const solved = new Set((db.prepare("SELECT DISTINCT incident FROM incident_runs WHERE outcome = 'solved'").all() as { incident: string }[]).map((r) => r.incident));
  const out: Record<string, { total: number; solved: number }> = {};
  for (const i of incidentDefs().values()) {
    const o = (out[i.module] ??= { total: 0, solved: 0 });
    o.total++;
    if (solved.has(i.id)) o.solved++;
  }
  return out;
}

const def = (id: string): IncidentDef => {
  const d = incidentDefs().get(id);
  if (!d) throw new IncidentError('No such incident', 404);
  return d;
};

export const isClusterIncident = (id: string) => incidentDefs().get(id)?.lab === CLUSTER_LAB;

/** Cluster incidents: make sure the cluster runs, heal it, break it the incident's way, then start the clock. */
export async function startClusterIncident(id: string): Promise<IncidentPane> {
  const d = def(id);
  const info = await getLab(CLUSTER_LAB).catch(() => undefined);
  if (!info) throw new IncidentError('The Kubernetes cluster lab is not installed on this server.', 503);
  const states = Object.values(info.nodes);
  if (!states.length || !states.every((s) => s === 'running')) {
    const r = await deployLab(CLUSTER_LAB);
    if (!r.ok) throw new IncidentError(`Could not start the cluster: ${r.error ?? ''}`, 500);
  }
  const r = await setupTask(CLUSTER_LAB, d.id).catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
  if (!r.ok) throw new IncidentError(`Could not set up the incident: ${r.error ?? ''}`, 500);
  const run = db.prepare('INSERT INTO incident_runs (incident, module) VALUES (?, ?)').run(d.id, d.module);
  return { id: d.id, module: d.module, title: d.title, level: d.level, minutes: d.minutes, ticket: d.ticket, lab: CLUSTER_LAB, runId: Number(run.lastInsertRowid), startedAt: Date.now(), hints: [], hintsTotal: d.hints.length };
}

/** Build the broken lab fresh and start the clock. */
export function startIncident(id: string): IncidentPane {
  const d = def(id);
  const lab = `inc-${d.id}`;
  const r = simDeploy(lab);
  if (!r.ok) throw new IncidentError(r.error ?? 'Could not build the lab', 500);
  const run = db.prepare('INSERT INTO incident_runs (incident, module) VALUES (?, ?)').run(d.id, d.module);
  return { id: d.id, module: d.module, title: d.title, level: d.level, minutes: d.minutes, ticket: d.ticket, lab, runId: Number(run.lastInsertRowid), startedAt: Date.now(), hints: [], hintsTotal: d.hints.length };
}

export function nextHint(p: IncidentPane): IncidentPane {
  const d = def(p.id);
  if (p.result) return p;
  if (p.hints.length >= d.hints.length) throw new IncidentError('No more hints. Give up to see the fix, or keep digging.');
  const hints = [...p.hints, d.hints[p.hints.length]];
  db.prepare('UPDATE incident_runs SET hints = ? WHERE id = ?').run(hints.length, p.runId);
  return { ...p, hints };
}

function finish(p: IncidentPane, solved: boolean): IncidentPane {
  const d = def(p.id);
  const seconds = Math.max(1, Math.round((Date.now() - p.startedAt) / 1000));
  const inTime = seconds <= d.minutes * 60;
  const stars = !solved ? 0 : inTime && p.hints.length === 0 ? 3 : inTime || p.hints.length <= 1 ? 2 : 1;
  db.prepare("UPDATE incident_runs SET finished_at = datetime('now'), outcome = ?, seconds = ?, stars = ? WHERE id = ?").run(solved ? 'solved' : 'gave-up', seconds, stars, p.runId);
  return { ...p, result: { solved, seconds, stars, cause: d.cause, find: d.find, solution: d.solution, walk: d.walk } };
}

/** Check whether the symptom is gone. Like SadServers, only the outcome is graded, not the way there. */
export async function checkIncident(p: IncidentPane): Promise<IncidentPane> {
  const d = def(p.id);
  if (p.result) return p;
  const checks: { label: string; ok: boolean }[] = [];
  for (const c of d.checks) {
    const r = (await execLab(p.lab, c.node, c.command).catch((e) => ({ ok: false, error: String(e?.message ?? e), output: '' }))) as { output?: string; error?: string };
    const hit = new RegExp(c.expect, 'm').test(r.output ?? '');
    checks.push({ label: c.label, ok: !r.error && (c.absent ? !hit : hit) });
  }
  db.prepare('UPDATE incident_runs SET checks = checks + 1 WHERE id = ?').run(p.runId);
  const next = { ...p, lastCheck: { at: Date.now(), checks } };
  return checks.every((c) => c.ok) ? finish(next, true) : next;
}

export function giveUp(p: IncidentPane): IncidentPane {
  return p.result ? p : finish(p, false);
}
