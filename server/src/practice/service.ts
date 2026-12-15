// Practice flow for module sessions: shared by the HTTP routes and the tutor's tools.
import { answerText } from './check.js';
import { explainFailure, configTips } from './labfeedback.js';
import * as store from '../db.js';
import { execLab, getLab, setupTask } from '../labs.js';
import { CLUSTER_LAB } from '../k8s/tasks.js';
import { NODES } from '../k8s/allow.js';
import { findModule } from './course.js';
import { nextItem, itemById, publicItem, recordAttempt, moduleStats, checkAnswer, allItems, setUnlockedLevel } from './engine.js';
import { db } from '../db.js';
import type { PaneState, PracticeItemView, PracticeResult } from '../types.js';
import type { PracticeItem } from './types.js';
import { builtinTopologies } from '../topologies.js';
import type { ModuleDef } from './course.js';
import { simDefs } from '../sim/labs.js';
import { taskNode } from './labnode.js';

/** Lab templates and the built-in map that mirrors each one. */
const LAB_TOPOLOGY: Record<string, string> = { 'ccna-routing': 'ccna-routing-triangle' };

export function topologyFor(m: ModuleDef, it?: PracticeItem) {
  const lab = it?.type === 'lab' ? it.lab ?? m.lab : undefined;
  const id = it?.topology ?? (lab ? LAB_TOPOLOGY[lab] : undefined) ?? m.topology;
  return id ? builtinTopologies[id] : undefined;
}

export class PracticeError extends Error {
  constructor(msg: string, public status = 400) {
    super(msg);
  }
}

export function moduleOf(sessionId: string) {
  const s = store.getSession(sessionId);
  if (!s) throw new PracticeError('Not found', 404);
  if (!s.module) throw new PracticeError('This session is not tied to a course module. Open a module from the sidebar.');
  const found = findModule(s.track, s.module);
  if (!found) throw new PracticeError(`Unknown module ${s.module}`, 404);
  return { session: s, ...found };
}

/** The device whose console a lab task opens on. */
export function labStartNode(it: PracticeItem, lab?: string) {
  if (it.type !== 'lab') return undefined;
  const def = lab ? simDefs().get(lab) : undefined;
  const nodes = def ? Object.keys(def.devices) : lab === CLUSTER_LAB ? [...NODES] : [...new Set((it.checks ?? []).map((c) => c.node))];
  const hosts = def ? Object.entries(def.devices).filter(([, d]) => d.kind === 'host' && !d.role).map(([n]) => n) : [];
  return taskNode(it.prompt, it.checks, nodes, it.start, hosts);
}

export const viewOf = (it: PracticeItem, moduleLab?: string): PracticeItemView => ({
  ...publicItem(it),
  lab: it.type === 'lab' ? it.lab ?? moduleLab : undefined,
  start: labStartNode(it, it.type === 'lab' ? it.lab ?? moduleLab : undefined),
  byTutor: it.id.includes('/tutor-') || undefined,
});

/** True when a module without generators has had every item answered right today: time for the tutor to write new ones. */
function needsTutor(moduleId: string, items: PracticeItem[], hasGenerators: boolean) {
  if (hasGenerators) return false;
  const today = new Date().toISOString().slice(0, 10);
  const rightToday = new Set((db.prepare("SELECT DISTINCT item_id FROM practice_attempts WHERE module = ? AND correct = 1 AND substr(created_at,1,10) = ?").all(moduleId, today) as { item_id: string }[]).map((r) => r.item_id));
  return items.every((i) => rightToday.has(i.id));
}

function save(sessionId: string, pane: PaneState) {
  store.savePane(sessionId, pane);
  return pane;
}

export function refreshStats(sessionId: string, pane = store.getPane(sessionId)) {
  const { module: m } = moduleOf(sessionId);
  if (!pane.practice) pane.practice = { module: m.id, moduleTitle: m.title };
  pane.practice.stats = moduleStats(m);
  pane.practice.reading = m.reading;
  pane.practice.lab = m.lab;
  pane.practice.needsTutor = needsTutor(m.id, allItems(m), m.generators.length > 0);
  return pane;
}

/** Put the next item for the session's module on the Practice tab. */
export function practiceNext(sessionId: string, seed = Date.now(), skipCurrent = false) {
  const { session, module: m } = moduleOf(sessionId);
  const exclude = skipCurrent ? store.getPane(sessionId).practice?.item?.id : undefined;
  const it = nextItem(session.track, m, seed, exclude);
  if (!it) throw new PracticeError('This module has no practice items yet.');
  return showItem(sessionId, it);
}

export function showItem(sessionId: string, it: PracticeItem) {
  const { module: m } = moduleOf(sessionId);
  const pane = store.getPane(sessionId);
  const view = viewOf(it, m.lab);
  pane.practice = { module: m.id, moduleTitle: m.title, item: view, topology: topologyFor(m, it) };
  // A task in the lab that is already open: switch its console to the task's device.
  if (view.type === 'lab' && view.start && pane.lab && pane.lab.id === view.lab) pane.lab.node = view.start;
  refreshStats(sessionId, pane);
  pane.activeTab = 'practice';
  return { pane: save(sessionId, pane), item: it };
}

function current(sessionId: string, itemId?: string) {
  const { session, module: m } = moduleOf(sessionId);
  const pane = store.getPane(sessionId);
  const cur = pane.practice?.item;
  if (!cur) throw new PracticeError('No practice item is open.');
  if (itemId && itemId !== cur.id) throw new PracticeError('That item is no longer the current one. Refresh.', 409);
  const it = itemById(session.track, m.id, cur.id);
  if (!it) throw new PracticeError('The current item no longer exists.', 410);
  return { session, module: m, pane, item: it };
}

/** Load the current item's map into the Topology tab (for tracing on it, or for the tutor to build on). */
export function showPracticeTopology(sessionId: string) {
  const pane = store.getPane(sessionId);
  const t = pane.practice?.topology;
  if (!t) throw new PracticeError('This item has no map.');
  pane.topology = structuredClone(t);
  if (t.view) pane.view = t.view;
  pane.trace = undefined;
  pane.highlight = undefined;
  pane.predictions = undefined;
  pane.hop = 0;
  pane.activeTab = 'topology';
  return { pane: save(sessionId, pane) };
}

/** Learner answers the current item. mcq/short are checked here; free answers go to the tutor. */
export function practiceAnswer(sessionId: string, itemId: string, answer: string | number, sure?: boolean) {
  const { session, module: m, pane, item } = current(sessionId, itemId);
  if (pane.practice!.result?.itemId === item.id && pane.practice!.result.correct !== null) throw new PracticeError('Already answered. Press Next.', 409);
  const text = String(answer).slice(0, 2000);
  if (item.type === 'lab') throw new PracticeError('Lab tasks are checked with "Check my work".');
  if (item.type === 'free') {
    if (!text.trim()) throw new PracticeError('Write an answer first.');
    pane.practice!.result = { itemId: item.id, correct: null, answer: text, expected: item.rubric };
    save(sessionId, pane);
    return { pane, forward: `[practice ${item.id}] ${item.prompt}\n\nMy answer: ${text}` };
  }
  const res = checkAnswer(item, typeof answer === 'number' ? answer : text)!;
  recordAttempt(session.track, m.id, item.id, text, res.correct, sure);
  pane.practice!.result = { itemId: item.id, correct: res.correct, answer: answerText(item, answer), expected: res.expected, explain: item.explain, sure, ...optionNotes(item, answer, res.correct) };
  refreshStats(sessionId, pane);
  return { pane: save(sessionId, pane) };
}

/** Per-option notes: the note on the option picked (when wrong), every wrong option's note, and the lesson section. */
export function optionNotes(item: PracticeItem, answer: string | number, correct: boolean) {
  const out: { note?: string; notes?: { option: string; note: string }[]; read?: string } = {};
  if (item.read) out.read = item.read;
  if (!item.notes || !item.options) return out;
  const right = new Set([item.answer].flat().map(Number));
  const picked = String(answer).split(',').map((x) => Number(x.trim())).filter((x) => !Number.isNaN(x));
  if (!correct) {
    const wrongPick = picked.find((i) => !right.has(i) && item.notes![i]);
    if (wrongPick !== undefined) out.note = item.notes[wrongPick];
  }
  out.notes = item.options.map((o, i) => ({ option: o, note: item.notes![i] })).filter((x, i) => x.note && !right.has(i));
  return out;
}

/** Tutor grades a free answer (or overrides any item after discussing it). */
export function gradePractice(sessionId: string, itemId: string, correct: boolean, feedback: string) {
  const { session, module: m, pane, item } = current(sessionId, itemId);
  const prev = pane.practice!.result;
  if (prev?.itemId === item.id && prev.correct !== null) throw new PracticeError('This item is already graded; the first grade stands.', 409);
  recordAttempt(session.track, m.id, item.id, prev?.answer ?? '', correct);
  pane.practice!.result = { itemId: item.id, correct, answer: prev?.answer, feedback, explain: item.explain ?? item.rubric };
  refreshStats(sessionId, pane);
  return { pane: save(sessionId, pane) };
}

/** Cluster lab items: heal the cluster and build this task's starting state (a minute or so). */
export async function prepareLabTask(sessionId: string, itemId?: string) {
  const { module: m, pane, item } = current(sessionId, itemId);
  if (item.type !== 'lab' || !item.task) throw new PracticeError('The current item has no cluster task.');
  const labId = item.lab ?? m.lab!;
  if (pane.lab?.id !== labId || !pane.lab.deployedAt) throw new PracticeError('Start the cluster first (Open the lab).', 409);
  const r = await setupTask(labId, item.task).catch((e) => ({ ok: false, error: String(e?.message ?? e), output: '' }));
  if (!r.ok) throw new PracticeError(`Task setup failed: ${r.error ?? ''} ${(r.output ?? '').slice(-400)}`.trim(), 500);
  const fresh = store.getPane(sessionId);
  if (fresh.practice) {
    fresh.practice.taskReady = item.id;
    fresh.practice.result = undefined;
  }
  if (fresh.lab && item.start) fresh.lab.node = item.start;
  return { pane: save(sessionId, fresh) };
}

/** Run the current lab item's checks against the running lab. */
export async function checkLabItem(sessionId: string, itemId?: string) {
  const { session, module: m, pane, item } = current(sessionId, itemId);
  if (item.type !== 'lab') throw new PracticeError('The current item is not a lab task.');
  const labId = item.lab ?? m.lab!;
  if (pane.lab?.id !== labId || !pane.lab.deployedAt) throw new PracticeError(`Start the lab first (${labId}).`, 409);
  const info = await getLab(labId).catch(() => undefined);
  if (!info || !Object.values(info.nodes).length || !Object.values(info.nodes).every((s) => s === 'running')) throw new PracticeError('The lab is not running. Start it from the Lab tab.', 409);
  if (item.task && pane.practice?.taskReady !== item.id) throw new PracticeError('Set up this task on the cluster first ("Set up task").', 409);
  const results: NonNullable<PracticeResult['checks']> = [];
  for (const c of item.checks ?? []) {
    const r = await execLab(labId, c.node, c.command).catch((e) => ({ ok: false, error: String(e?.message ?? e), output: '' }));
    const out = (r as any).output ?? '';
    const hit = new RegExp(c.expect, 'm').test(out);
    const ok = !(r as any).error && (c.absent ? !hit : hit);
    results.push({
      label: c.label,
      ok,
      output: ok ? undefined : `${c.node}# ${c.command}\n${((r as any).error ?? out).slice(-600)}`,
      found: ok ? undefined : explainFailure(c, out, (r as any).error),
    });
  }
  const passed = results.every((r) => r.ok);
  // On a pass: review tips from the running-config of each device the task graded.
  let tips: string[] | undefined;
  if (passed && !item.task) {
    tips = [];
    for (const node of [...new Set((item.checks ?? []).map((c) => c.node))]) {
      const r = await execLab(labId, node, 'show running-config').catch(() => undefined);
      if (r && (r as any).output) tips.push(...configTips(node, (r as any).output));
    }
    tips = tips.slice(0, 3);
  }
  const prev = pane.practice!.result;
  const already = prev?.itemId === item.id ? prev.correct : undefined;
  // First check counts as the attempt; a later pass after a failed first check is recorded as the fix.
  if (already === undefined || (already === false && passed)) recordAttempt(session.track, m.id, item.id, passed ? 'checks passed' : 'checks failed', passed);
  pane.practice!.result = { itemId: item.id, correct: passed ? true : already === true ? true : false, checks: results, explain: item.explain, tips };
  refreshStats(sessionId, pane);
  return { pane: save(sessionId, pane), passed, results };
}

/** The module's lab tasks, with whether each was done, so the Lab tab can list them by lab. */
export function moduleLabTasks(sessionId: string) {
  // A free chat has no module, so no tasks (the browser may still ask while it switches sessions).
  if (store.getSession(sessionId) && !store.getSession(sessionId)!.module) return { tasks: [] };
  const { module: m } = moduleOf(sessionId);
  const rows = db.prepare('SELECT item_id, correct FROM practice_attempts WHERE module = ?').all(m.id) as { item_id: string; correct: number }[];
  const right = new Set(rows.filter((r) => r.correct).map((r) => r.item_id));
  const tried = new Set(rows.map((r) => r.item_id));
  const tasks = allItems(m)
    .filter((it) => it.type === 'lab' && (it.lab ?? m.lab))
    .map((it) => ({ ...viewOf(it, m.lab), done: right.has(it.id), tried: tried.has(it.id) }));
  return { tasks };
}

/** Put a chosen item of the module on the Practice tab (the Lab tab's task list), whatever its level. */
export function pickItem(sessionId: string, itemId: string, tab?: PaneState['activeTab']) {
  const { session, module: m } = moduleOf(sessionId);
  const it = allItems(m).find((x) => x.id === itemId) ?? itemById(session.track, m.id, itemId);
  if (!it || it.id.startsWith('gen:')) throw new PracticeError('That item is not in this module.', 404);
  const r = showItem(sessionId, it);
  if (tab) {
    r.pane.activeTab = tab;
    save(sessionId, r.pane);
  }
  return r;
}

/** Jump the module's ladder to a level (or back down to 1), then show the next item there. */
export function chooseLevel(sessionId: string, level: number) {
  const { module: m } = moduleOf(sessionId);
  if (!Number.isInteger(level) || level < 1 || level > 4) throw new PracticeError('level must be 1 to 4');
  setUnlockedLevel(m.id, level);
  return practiceNext(sessionId);
}
