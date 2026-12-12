// "Build it" drills: a short spec, the learner types the whole config from memory, and it is checked line by line.
// Content: content/<track>/buildit/*.yaml, a list of drills (see Drill). Each drill steps up through three modes:
// hints (the skeleton is shown) -> recall (no hints) -> timed (no hints, beat target_seconds).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { db } from '../db.js';
import { cmdTokens } from './check.js';

db.exec(`CREATE TABLE IF NOT EXISTS buildit_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  track TEXT NOT NULL,
  drill_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  correct INTEGER NOT NULL,
  seconds INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS buildit_drill ON buildit_attempts(drill_id, id);`);

/** One required config line. `line` (or any of a list) must appear; with `under`, inside that parent block. */
export interface Requirement {
  line: string | string[];
  under?: string | string[]; // parent command, e.g. "interface g0/1" or "router ospf 1"
  label?: string; // shown to the learner, e.g. "Gi0/1 is an access port"
}
export interface Drill {
  id: string; // unique across the track, e.g. ch04-access-b1
  module: string; // module id, e.g. ch04-access
  title: string;
  level?: number; // 1..4, same ladder as practice items
  device?: string; // e.g. SW1 (shown only)
  spec: string; // markdown: what to configure
  hints: string[]; // shown in hints mode: the skeleton, one line each
  solution: string; // a full correct config, one command per line (shown after checking)
  require: Requirement[];
  forbid?: { line: string; under?: string; label?: string }[]; // lines that must NOT be there
  target_seconds?: number; // timed mode goal (default 120)
  ordered?: boolean; // required lines in the same block (or global) must appear in the order listed, e.g. ACL entries
}
export type Mode = 'hints' | 'recall' | 'timed';

const contentDir = () => process.env.LABPANE_CONTENT ?? path.resolve('content');
const cache = new Map<string, Drill[]>();
export function loadDrills(track: string): Drill[] {
  if (cache.has(track)) return cache.get(track)!;
  const dir = path.join(contentDir(), track, 'buildit');
  const drills: Drill[] = [];
  if (existsSync(dir))
    for (const f of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort())
      drills.push(...((parse(readFileSync(path.join(dir, f), 'utf8')) ?? []) as Drill[]));
  cache.set(track, drills);
  return drills;
}
export const drillsFor = (track: string, moduleId: string) => loadDrills(track).filter((d) => d.module === moduleId);
export const drillById = (track: string, id: string) => loadDrills(track).find((d) => d.id === id);

// --- Matching ------------------------------------------------------------------------------------

/** Token-wise match with IOS abbreviations ("sw mode acc" = "switchport mode access") and interface variants. */
export function lineMatch(expected: string, got: string): boolean {
  const e = cmdTokens(expected);
  const g = cmdTokens(got);
  if (!e.length || e.length !== g.length) return false;
  // Words written with capitals in the content are names (VLAN, ACL, pool, user): no abbreviating those.
  const names = new Set(expected.split(/\s+/).filter((w) => /[A-Z]/.test(w)).map((w) => w.toLowerCase()));
  return e.every((et, i) => {
    const gt = g[i];
    if (gt === et) return true;
    if (names.has(et)) return false;
    return /^[a-z][a-z-]+$/.test(et) && gt.length >= 2 && /^[a-z-]+$/.test(gt) && et.startsWith(gt);
  });
}
const anyMatch = (forms: string | string[], got: string) => (Array.isArray(forms) ? forms : [forms]).some((f) => lineMatch(f, got));

// Commands that open a sub-mode; the lines after them belong to that block until the next one, "exit" or "end".
// Matched token by token, so "in g0/1", "lin vty 0 4" and "ip acc ext WEB" open blocks too.
const BLOCKS: string[][] = [
  ['interface'], ['router', 'ospf'], ['router', 'eigrp'], ['router', 'rip'], ['router', 'bgp'], ['line'], ['ip', 'access-list'], ['ipv6', 'access-list'], ['ip', 'dhcp', 'pool'], ['ipv6', 'dhcp', 'pool'],
  ['ipv6', 'router'], ['key', 'chain'], ['class-map'], ['policy-map'], ['crypto', 'isakmp', 'policy'], ['crypto', 'map'], ['wlan'], ['aaa', 'group'],
  ['spanning-tree', 'mst', 'configuration'],
];
function isBlock(line: string): boolean {
  const t = cmdTokens(line);
  if (t[0] === 'vlan' || /^vlan\d/.test(t[0] ?? '')) return /^vlan( \d+([,-]\d+)*)?$/i.test(line.trim().replace(/\s+/g, ' ')) && t.length <= 2;
  if (/^(fastethernet|gigabitethernet|tengigabitethernet|ethernet|serial|loopback|port-channel|tunnel|vlan)\d/.test(t[1] ?? '') && 'interface'.startsWith(t[0]) && t[0].length >= 2) return true;
  return BLOCKS.some((b) => b.length <= t.length && b.every((w, i) => w === t[i] || (t[i].length >= 2 && w.startsWith(t[i]))));
}
// Commands that only exist globally: they never belong to the block above them, even without "exit".
const GLOBAL = /^(hostname|ip route|ipv6 route\b|ip routing|ipv6 unicast-routing|ip domain|ip name-server|ip dhcp excluded|ip dhcp snooping(?! trust| limit)|ip arp inspection vlan|ip nat (inside|outside) source|ip nat pool|ip ssh|username|enable|service|banner|ntp|logging(?! synchronous)|snmp-server|spanning-tree (mode|vlan [\d,-]+ (priority|root)|portfast default|portfast bpduguard|extend|loopguard)|access-list|errdisable|cdp run|lldp run|no (ip domain|cdp run|lldp run)|crypto key|aaa new-model|aaa authentication|vtp|port-channel load-balance|clock|copy|write|end$|exit$|do )/i;

interface Parsed {
  global: string[];
  blocks: { header: string; lines: string[] }[];
  seq: { header?: string; line: string }[]; // every config line in typed order, with its block header
}
/** Expands "interface range gi0/1 - 3" and "interface range gi0/1, gi0/5" into one header per interface. */
function rangeHeaders(header: string): string[] {
  const m = header.match(/^in[a-z]*\s+ra[a-z]*\s+(.+)$/i);
  if (!m) return [header];
  const out: string[] = [];
  for (const part of m[1].split(',')) {
    const r = part.trim().match(/^([a-z-]+\s*[\d/]*\/)(\d+)\s*-\s*(\d+)$/i);
    if (r) for (let n = Number(r[2]); n <= Number(r[3]); n++) out.push(`interface ${r[1].replace(/\s+/g, '')}${n}`);
    else out.push(`interface ${part.trim()}`);
  }
  return out;
}
export function parseConfig(text: string): Parsed {
  const global: string[] = [];
  const blocks: Parsed['blocks'] = [];
  const seq: Parsed['seq'] = [];
  let current: Parsed['blocks'] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*[\w.-]+(\([\w-]+\))?#\s*/, '').trim(); // drop a pasted prompt like "SW1(config-if)#"
    if (!line || line.startsWith('!') || /^(conf(igure)?( t(erminal)?)?|en(able)?)$/i.test(line)) continue;
    if (/^(exit|end)$/i.test(line)) { current = []; continue; }
    if (isBlock(line) && !GLOBAL.test(line)) {
      current = rangeHeaders(line).map((header) => ({ header, lines: [] }));
      blocks.push(...current);
      continue;
    }
    if (GLOBAL.test(line) || !current.length) { global.push(line); seq.push({ line }); }
    else for (const b of current) { b.lines.push(line); seq.push({ header: b.header, line }); }
  }
  return { global, blocks, seq };
}

function present(p: Parsed, line: string | string[], under?: string | string[]): boolean {
  if (!under) return p.global.some((g) => anyMatch(line, g)) || p.blocks.some((b) => b.lines.some((l) => anyMatch(line, l)) || anyMatch(line, b.header));
  return p.blocks.some((b) => anyMatch(under, b.header) && b.lines.some((l) => anyMatch(line, l)));
}

export interface DrillResult {
  correct: boolean;
  results: { label: string; ok: boolean }[];
  forbidden: string[]; // labels of forbidden lines that were found
}
export function checkDrill(d: Drill, config: string): DrillResult {
  const p = parseConfig(config);
  const show = (forms: string | string[]) => (Array.isArray(forms) ? forms[0] : forms);
  const results = d.require.map((r) => ({
    label: r.label ?? (r.under ? `${show(r.under)}: ${show(r.line)}` : show(r.line)),
    ok: present(p, r.line, r.under),
  }));
  const forbidden = (d.forbid ?? []).filter((f) => present(p, f.line, f.under)).map((f) => f.label ?? f.line);
  if (d.ordered) {
    // First position of each requirement in typed order; within the same block they must increase.
    const pos = d.require.map((r) => p.seq.findIndex((x) => anyMatch(r.line, x.line) && (!r.under ? true : !!x.header && anyMatch(r.under, x.header))));
    const inOrder = d.require.every((r, i) => {
      const j = d.require.findIndex((q, k) => k > i && JSON.stringify(q.under) === JSON.stringify(r.under));
      return j < 0 || pos[i] < 0 || pos[j] < 0 || pos[i] < pos[j];
    });
    results.push({ label: 'Lines are in the order asked (first match wins)', ok: inOrder });
  }
  return { correct: results.every((r) => r.ok) && !forbidden.length, results, forbidden };
}

// --- Progress ------------------------------------------------------------------------------------

export const DEFAULT_TARGET = 120;
/** The mode a drill is at: first with hints, then from memory, then against the clock. */
export function drillMode(drillId: string): { mode: Mode; mastered: boolean; best?: number } {
  const rows = db.prepare('SELECT mode, correct, seconds FROM buildit_attempts WHERE drill_id = ? AND correct = 1').all(drillId) as { mode: Mode; seconds: number | null }[];
  const passed = (m: Mode) => rows.some((r) => r.mode === m);
  const d = drillById('ccna', drillId);
  const target = d?.target_seconds ?? DEFAULT_TARGET;
  const timed = rows.filter((r) => r.mode === 'timed' && r.seconds != null).map((r) => r.seconds!);
  const best = timed.length ? Math.min(...timed) : undefined;
  if (best != null && best <= target) return { mode: 'timed', mastered: true, best };
  if (passed('recall') || passed('timed')) return { mode: 'timed', mastered: false, best };
  if (passed('hints')) return { mode: 'recall', mastered: false };
  return { mode: 'hints', mastered: false };
}
export function recordDrill(track: string, drillId: string, mode: Mode, correct: boolean, seconds?: number) {
  db.prepare('INSERT INTO buildit_attempts (track, drill_id, mode, correct, seconds) VALUES (?, ?, ?, ?, ?)').run(track, drillId, mode, correct ? 1 : 0, seconds ?? null);
}
/** Last time a drill was passed (any mode), for spacing in the daily session. */
export function lastPassed(drillId: string): string | undefined {
  const r = db.prepare('SELECT created_at FROM buildit_attempts WHERE drill_id = ? AND correct = 1 ORDER BY id DESC LIMIT 1').get(drillId) as { created_at: string } | undefined;
  return r?.created_at;
}
/** What the learner sees before checking: no solution, no requirement list; hints only in hints mode. */
export function drillView(d: Drill, mode: Mode) {
  return { id: d.id, module: d.module, title: d.title, level: d.level ?? 3, device: d.device, spec: d.spec, mode, hints: mode === 'hints' ? d.hints : [], target_seconds: d.target_seconds ?? DEFAULT_TARGET };
}
