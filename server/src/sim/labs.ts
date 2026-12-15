// Simulator labs: definitions in content/labs-sim/<id>.json, running state in SQLite, terminals over the same
// websocket protocol as the containerlab helper (so the Lab tab, the tutor and the auto-checks work unchanged).
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { parse as parseYaml } from 'yaml';
import { db, currentUserId, runAsUser } from '../db.js';
import type { Topology } from '../types.js';
import { newDevice, parseIfName, findIface, type SimState, type DeviceKind } from './model.js';
import { ospfUpdate } from './ospf.js';
import { dnsQuery, drainLogs, routeText, routingTable, walk } from './net.js';
import { Recorder } from './trace.js';
import type { PacketTrace, DeviceTable } from '../types.js';
import { execLine, newSession, prompt, help, complete, sshLogin, type Session } from './cli.js';
import { apsOf, httpRequest, newWlc, wlcLine } from './apps.js';
import { newDevState } from './ansible.js';

export interface SimLabDef {
  id: string;
  track: string;
  title: string;
  description: string;
  cli?: string;
  devices: Record<string, { kind: DeviceKind; model?: string; config?: string[]; ip?: string; mask?: string; gw?: string; dhcp?: boolean; services?: number[]; records?: Record<string, string>; dns?: string; mac?: string; ip6?: string; gw6?: string; auto6?: boolean;
    // appliances on a host: 'api' controller (user/pass), 'wlc' wireless controller (mgmtVlan), 'ap' access point (wlc = controller address)
    role?: 'api' | 'wlc' | 'ap' | 'dev'; user?: string; pass?: string; mgmtVlan?: number; wlc?: string;
    // v2.0 labs: files on a PC or file server, SCP/SFTP accounts, an AAA server, a rogue router advertisement, router flash files
    files?: Record<string, string>; users?: Record<string, string>; aaa?: { proto: 'tacacs+' | 'radius'; key: string; users: Record<string, string> }; rogueRa?: string; flash?: Record<string, string> }>;
  links: [string, string, string, string][]; // devA, ifA, devB, ifB (short names are fine)
  run?: [string, string][]; // [device, exec command] run after the configs, e.g. a PC pinging to leave a port err-disabled
  topology?: Topology;
  incident?: string; // a lab built for an incident: hidden from lab lists until it runs
}

/** An incident (SadServers-style): a ticket, a working lab with a fault added, checks that the symptom is gone. */
export interface IncidentDef {
  id: string;
  module: string;
  title: string;
  level: 'easy' | 'medium' | 'hard';
  minutes: number;
  lab: string; // the base lab
  ticket: string; // what the user reports: the symptom only
  start?: string; // device whose console opens first
  config?: Record<string, string[]>; // extra config lines per device (global config mode), after the base lab's
  hosts?: Record<string, { ip?: string; mask?: string; gw?: string; dns?: string; dhcp?: boolean; services?: number[] }>;
  run?: [string, string][];
  checks: { node: string; command: string; expect: string; absent?: boolean; label: string }[];
  hints: string[];
  cause: string; // the root cause, for the post-mortem
  find: string; // how a good engineer finds it
  solution: Record<string, string[]>; // lines that fix it, per device, typed from privileged mode (tests run them)
  setup?: Record<string, string>; // cluster incidents: setup scripts per node (run from the lab template by the helper)
  walk?: { from: string; to: string; kind?: 'ping' | 'tcp' | 'dns'; port?: number };
  // false when the guard checks only make sense once the fault's config exists (tests skip the base-lab pass)
  baseCheck?: boolean;
}

let incidents: Map<string, IncidentDef> | undefined;
export function incidentDefs(): Map<string, IncidentDef> {
  if (incidents) return incidents;
  simDefs();
  return incidents!;
}

function loadIncidents(base: Map<string, SimLabDef>) {
  incidents = new Map();
  // CKA incidents run on the real cluster lab: no simulator lab is built for them.
  const kdir = path.join(contentDir(), 'cka', 'incidents');
  if (existsSync(kdir))
    for (const f of readdirSync(kdir).filter((x) => x.endsWith('.yaml')).sort()) {
      const doc = parseYaml(readFileSync(path.join(kdir, f), 'utf8')) as { module?: string; incidents?: IncidentDef[] } | null;
      for (const inc of doc?.incidents ?? []) {
        inc.module ??= doc!.module!;
        if (incidents.has(inc.id)) throw new Error(`incident ${inc.id} (${f}): duplicate id`);
        incidents.set(inc.id, inc);
      }
    }
  const dir = path.join(contentDir(), 'ccna', 'incidents');
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.yaml')).sort()) {
    const doc = parseYaml(readFileSync(path.join(dir, f), 'utf8')) as { module?: string; incidents?: IncidentDef[] } | null;
    for (const inc of doc?.incidents ?? []) {
      inc.module ??= doc!.module!;
      const lab = base.get(inc.lab);
      if (!lab) throw new Error(`incident ${inc.id} (${f}): no lab ${inc.lab}`);
      if (incidents.has(inc.id)) throw new Error(`incident ${inc.id} (${f}): duplicate id`);
      incidents.set(inc.id, inc);
      const devices = structuredClone(lab.devices);
      for (const [n, lines] of Object.entries(inc.config ?? {})) {
        if (!devices[n]) throw new Error(`incident ${inc.id}: no device ${n} in ${inc.lab}`);
        devices[n].config = [...(devices[n].config ?? []), ...lines];
      }
      for (const [n, h] of Object.entries(inc.hosts ?? {})) {
        if (!devices[n]) throw new Error(`incident ${inc.id}: no device ${n} in ${inc.lab}`);
        Object.assign(devices[n], h);
      }
      const id = `inc-${inc.id}`;
      base.set(id, { ...lab, id, title: `Incident: ${inc.title}`, description: inc.ticket, devices, run: [...(lab.run ?? []), ...(inc.run ?? [])], incident: inc.id, topology: lab.topology && { ...lab.topology, id: `lab-${id}` } });
    }
  }
}

db.exec(`CREATE TABLE IF NOT EXISTS sim_labs (id TEXT PRIMARY KEY, state TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))`);

const contentDir = () => process.env.LABPANE_CONTENT ?? path.resolve('content');
let defs: Map<string, SimLabDef> | undefined;
export function simDefs(): Map<string, SimLabDef> {
  if (defs) return defs;
  defs = new Map();
  const dir = path.join(contentDir(), 'labs-sim');
  if (existsSync(dir)) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
      const d = JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as SimLabDef;
      defs.set(d.id, d);
    }
  }
  loadIncidents(defs);
  return defs;
}
export const isSimLab = (id: string) => simDefs().has(id);

/** Build a fresh lab from its definition: devices, cables, then each device's starting config typed in like a learner would. */
export function buildLab(def: SimLabDef, now = Date.now()): SimState {
  const st: SimState = { devices: {}, links: [] };
  for (const [name, d] of Object.entries(def.devices)) {
    const dev = newDevice(name, d.kind, { model: d.model });
    if (d.kind === 'host') {
      dev.host = { ip: d.ip, mask: d.mask, gw: d.gw, dhcp: d.dhcp || undefined, services: d.services, records: d.records, dns: d.dns, auto6: d.auto6 || undefined };
      if (d.ip6) {
        const [a, len] = d.ip6.split('/');
        Object.assign(dev.host, { ip6: a, len6: Number(len ?? 64), gw6: d.gw6 });
      }
      if (d.mac) dev.ifaces[0].mac = d.mac;
      if (d.role === 'api') {
        dev.host.api = { user: d.user ?? 'devnet', pass: d.pass ?? 'Labpane1', tokens: [], log: [] };
        dev.host.services = [...new Set([...(d.services ?? []), 443])];
      }
      if (d.role === 'wlc') {
        dev.host.wlc = newWlc();
        dev.host.wlc.ifaces.management = { vlan: d.mgmtVlan ?? 0, ip: d.ip, mask: d.mask, gw: d.gw };
      }
      if (d.role === 'ap') dev.host.ap = { wlc: d.wlc ?? '' };
      if (d.role === 'dev') dev.host.dev = newDevState();
      if (d.files) dev.host.files = { ...d.files };
      if (d.users) dev.host.users = { ...d.users };
      if (d.aaa) {
        dev.host.aaa = { proto: d.aaa.proto, key: d.aaa.key, users: { ...d.aaa.users }, log: [] };
        dev.host.services = [...new Set([...(d.services ?? []), d.aaa.proto === 'tacacs+' ? 49 : 1812])];
      }
      if (d.rogueRa) dev.host.rogueRa = d.rogueRa;
    }
    if (d.flash) dev.flash = { ...d.flash };
    st.devices[name] = dev;
  }
  const full = (dev: string, ifn: string) => {
    const d = st.devices[dev];
    if (!d) throw new Error(`lab ${def.id}: no device ${dev}`);
    const n = d.kind === 'host' ? ifn : parseIfName(ifn);
    const f = n && findIface(d, n);
    if (!f) throw new Error(`lab ${def.id}: ${dev} has no interface ${ifn}`);
    return f.name;
  };
  for (const [a, ai, b, bi] of def.links) st.links.push({ a: [a, full(a, ai)], b: [b, full(b, bi)] });
  for (const [name, d] of Object.entries(def.devices)) {
    if (!d.config?.length) continue;
    const s = newSession(name, 'config');
    for (const line of d.config) {
      const r = execLine(st, s, line, now);
      if (/% |Command rejected/.test(r.out.replace(/^% Generating .*$/m, ""))) throw new Error(`lab ${def.id}: ${name}: "${line}" -> ${r.out.trim()}`);
    }
  }
  // Routers in a lab file come up together: forget the election their one-by-one configuration produced
  // and elect afresh (highest priority, then highest router ID), quietly.
  if (Object.values(st.devices).some((x) => x.ospf || x.ospf6)) {
    for (const x of Object.values(st.devices)) {
      for (const f of x.ifaces) for (const o of [f.ospf, f.ospf6]) if (o) o.dr = o.bdr = o.since = undefined;
      for (const o of [x.ospf, x.ospf6]) if (o) o.nbrs = [];
    }
    ospfUpdate(st, now);
    drainLogs(st);
    // standing warnings (area mismatch, duplicate router ID) show up on the learner's first command
    for (const x of Object.values(st.devices)) for (const o of [x.ospf, x.ospf6]) if (o) o.warned = [];
  }
  const runSess = new Map<string, Session>();
  for (const [name, line] of def.run ?? []) {
    if (!st.devices[name]) throw new Error(`lab ${def.id}: no device ${name}`);
    if (!runSess.has(name)) runSess.set(name, newSession(name, 'priv'));
    execLine(st, runSess.get(name)!, line, now);
  }
  for (const dev of Object.values(st.devices)) dev.log = [];
  return st;
}

// ---------- running state ----------

// Each account has its own copy of every lab: keys and events carry the user id.
const cache = new Map<string, SimState>();
const ukey = (id: string) => `${currentUserId()}:${id}`;
const bus = new EventEmitter();
bus.setMaxListeners(200);

function load(id: string): SimState | undefined {
  if (cache.has(ukey(id))) return cache.get(ukey(id));
  const row = db.prepare('SELECT state FROM sim_labs WHERE id = ?').get(id) as { state: string } | undefined;
  if (!row) return undefined;
  const st = JSON.parse(row.state) as SimState;
  cache.set(ukey(id), st);
  return st;
}
function save(id: string, st: SimState) {
  cache.set(ukey(id), st);
  db.prepare("INSERT INTO sim_labs (id, state, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at").run(id, JSON.stringify(st));
}

/** What the device is, in words for the lab's device buttons. */
function nodeLabel(d: SimLabDef['devices'][string]) {
  if (d.role === 'api') return 'controller';
  if (d.role === 'wlc') return 'wireless controller';
  if (d.role === 'ap') return 'access point';
  if (d.role === 'dev') return 'automation host';
  if (d.kind === 'l3switch') return 'L3 switch';
  if (d.kind === 'host') return d.services?.length ? 'server' : 'PC';
  return d.kind;
}

export function simMeta(def: SimLabDef) {
  return {
    id: def.id,
    track: def.track,
    title: def.title,
    description: def.description,
    cli: def.cli ?? 'Labpane IOS simulator: Cisco-style CLI (abbreviations, ?, Tab). PCs take ipconfig, ping, tracert and arp -a.',
    nodes: Object.fromEntries(Object.entries(def.devices).map(([n, d]) => [n, { kind: d.kind === 'l3switch' ? ('switch' as const) : d.kind, label: nodeLabel(d), shell: ['ios'] }])),
    topology: def.topology,
    sim: true,
  };
}

export function simList() {
  return [...simDefs().values()].filter((def) => !def.incident || load(def.id)).map((def) => {
    const st = load(def.id);
    return { id: def.id, meta: simMeta(def), nodes: st ? Object.fromEntries(Object.keys(st.devices).map((n) => [n, 'running'])) : {} };
  });
}

export function simDeploy(id: string): { ok: boolean; nodes?: Record<string, string>; output?: string; error?: string } {
  const def = simDefs().get(id);
  if (!def) return { ok: false, error: 'No such lab' };
  try {
    const st = buildLab(def);
    save(id, st);
    bus.emit(`reset:${ukey(id)}`);
    return { ok: true, nodes: Object.fromEntries(Object.keys(st.devices).map((n) => [n, 'running'])) };
  } catch (e: any) {
    return { ok: false, error: String(e?.message ?? e) };
  }
}

/** Run lines on a device from privileged mode, as a learner would type them (tests and give-up demos). */
export function simType(id: string, node: string, lines: string[]) {
  const st = load(id);
  if (!st) return { error: 'The lab is not running.' };
  const s = newSession(node, 'priv');
  const out: string[] = [];
  for (const l of lines) out.push(execLine(st, s, l).out);
  save(id, st);
  return { out: out.join('\n') };
}

export function simDestroy(id: string): { ok: boolean; output?: string; error?: string } {
  cache.delete(ukey(id));
  db.prepare('DELETE FROM sim_labs WHERE id = ?').run(id);
  bus.emit(`reset:${ukey(id)}`);
  return { ok: true };
}

/** A command run for a check. Reachability tests (ping, traceroute) get one silent warm-up run first,
 *  like a learner pinging twice: IOS drops the first packet at each hop that is still resolving ARP,
 *  and a grade should not depend on which caches happen to be warm. */
export function execForCheck(st: SimState, node: string, command: string, now = Date.now()) {
  if (/^\s*(ping|tracert|traceroute)\b/i.test(command)) execLine(st, newSession(node, 'priv'), command, now);
  return execLine(st, newSession(node, 'priv'), command, now);
}

/** One command in a fresh privileged session (tutor checks and lab auto-checks). */
export function simExec(id: string, node: string, command: string): { ok: boolean; output?: string; error?: string } {
  const st = load(id);
  if (!st) return { ok: false, error: 'The lab is not running.' };
  if (!st.devices[node]) return { ok: false, error: `No node ${node}` };
  const r = execForCheck(st, node, command);
  publishLogs(id, r.logs);
  save(id, st);
  return { ok: true, output: r.out };
}

function publishLogs(id: string, logs: Record<string, string[]>) {
  for (const [dev, lines] of Object.entries(logs)) bus.emit(`log:${ukey(id)}:${dev}`, lines);
}

// ---------- terminal line discipline ----------

export interface SimShell {
  write(data: Buffer | string): void;
  resize(cols: number, rows: number): void;
  close(): void;
}

export function simShell(id: string, node: string, on: { data: (b: Buffer) => void; exit: (info: { code?: number; error?: string }) => void }): SimShell {
  const send = (s: string) => on.data(Buffer.from(s.replace(/\r?\n/g, '\r\n'), 'utf8'));
  const uid = currentUserId(); // keystrokes and log events may arrive from other async contexts
  const evKey = ukey(id);
  const st0 = load(id);
  if (!st0 || !st0.devices[node]) {
    setTimeout(() => on.exit({ error: st0 ? `No node ${node}` : 'The lab is not running.' }));
    return { write() {}, resize() {}, close() {} };
  }
  let sess: Session = newSession(node, st0.devices[node].kind === 'host' ? 'priv' : 'user');
  let line = '';
  const hist: string[] = [];
  let hi = 0;
  let esc = '';
  let closed = false;
  const st = () => runAsUser(uid, () => load(id));
  const showPrompt = () => {
    const s = st();
    if (s) send(prompt(s, sess) + line);
  };
  const onLog = (lines: string[]) => {
    if (closed) return;
    send('\n' + lines.join('\n') + '\n');
    showPrompt();
  };
  const onReset = () => {
    if (closed) return;
    closed = true;
    bus.off(`log:${evKey}:${node}`, onLog);
    bus.off(`reset:${evKey}`, onReset);
    on.exit({ code: 0 });
  };
  bus.on(`log:${evKey}:${node}`, onLog);
  bus.on(`reset:${evKey}`, onReset);
  const kind = st0.devices[node].kind;
  send(`\n${kind === 'host' ? `${node}: type help for commands.` : `${node} console (Labpane IOS simulator). Press ? for help, Tab to complete.`}\n\n`);
  showPrompt();

  const submit = () => {
    const s = st();
    if (!s) return;
    send('\n');
    const text = line;
    line = '';
    if (text.trim()) {
      hist.push(text);
      if (hist.length > 50) hist.shift();
    }
    hi = hist.length;
    const r = execLine(s, sess, text);
    publishLogs(id, r.logs);
    save(id, s);
    if (r.out) send(r.out);
    showPrompt();
  };
  const setLine = (t: string) => {
    send('\b \b'.repeat(line.length));
    line = t;
    send(line);
  };

  let prevCR = false;
  const key = (ch: string) => {
    const s = st();
    if (!s) return;
    if (ch !== '\n') prevCR = false;
    if (esc) {
      esc += ch;
      if (esc.length === 2 && ch !== '[' && ch !== 'O') esc = '';
      else if (esc.length >= 3 && /[A-Za-z~]/.test(ch)) {
        const code = esc.slice(2);
        esc = '';
        if (code === 'A' && hi > 0) setLine(hist[--hi]);
        else if (code === 'B') setLine(hi < hist.length - 1 ? hist[++hi] : ((hi = hist.length), ''));
      }
      return;
    }
    switch (ch) {
      case '\x1b':
        esc = ch;
        return;
      case '\r':
        prevCR = true;
        return submit();
      case '\n':
        if (prevCR) return void (prevCR = false);
        return submit();
      case '\x7f':
      case '\b':
        if (line.length) {
          line = line.slice(0, -1);
          send('\b \b');
        }
        return;
      case '\x03': // Ctrl+C
        line = '';
        send('^C\n');
        if (sess.mode !== 'user' && sess.mode !== 'priv' && kind !== 'host') sess = { ...sess, mode: 'priv', ifs: [], vlans: [] };
        return showPrompt();
      case '\x1a': // Ctrl+Z = end
        line = '';
        send('^Z\n');
        if (kind !== 'host' && sess.mode !== 'user' && sess.mode !== 'priv') {
          const r = execLine(s, sess, 'end');
          save(id, s);
          if (r.out) send(r.out);
        }
        return showPrompt();
      case '\x15': // Ctrl+U
        return setLine('');
      case '\x10': // Ctrl+P
        if (hi > 0) setLine(hist[--hi]);
        return;
      case '\x0e': // Ctrl+N
        setLine(hi < hist.length - 1 ? hist[++hi] : ((hi = hist.length), ''));
        return;
      case '\t': {
        const n = complete(s, sess, line);
        if (n !== line) setLine(n);
        return;
      }
      case '?':
        if (kind === 'host') {
          line += ch;
          send(ch);
          return;
        }
        send('?\n' + help(s, sess, line));
        return showPrompt();
    }
    if (ch >= ' ' && line.length < 400) {
      line += ch;
      send(ch);
    }
  };

  return {
    write(data) {
      if (closed) return;
      const text = Buffer.isBuffer(data) ? data.toString('utf8') : data;
      // Bracketed paste markers and other sequences are filtered by the escape state machine.
      for (const ch of text) key(ch);
    },
    resize() {},
    close() {
      if (closed) return;
      closed = true;
      bus.off(`log:${evKey}:${node}`, onLog);
      bus.off(`reset:${evKey}`, onReset);
    },
  };
}

// ---------- packet walk ----------

const ifKey = (n: string) => {
  const m = n.toLowerCase().replace(/\s+/g, '').match(/^([a-z]+)-?([\d/.:]+)$/);
  return m ? m[1][0] + m[2] : n.toLowerCase();
};
const isIpv4 = (x: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x);

export interface WalkReq {
  from: string;
  to: string; // an IP address or a name
  kind: 'ping' | 'tcp' | 'dns';
  port?: number;
  clear?: boolean; // empty every ARP cache and MAC table first, to see the whole story
  predict?: boolean; // ask the learner to fill in headers at some steps first
}

/** Send one packet through a running simulator lab and return every step it took, for the map. */
export function simWalk(id: string, req: WalkReq): { trace: PacketTrace } | { error: string } {
  const def = simDefs().get(id);
  const st = load(id);
  if (!def || !st) return { error: 'The lab is not running. Start it first.' };
  const d = st.devices[req.from];
  if (!d) return { error: `No device ${req.from} in this lab.` };
  const now = Date.now();
  if (req.clear)
    for (const x of Object.values(st.devices)) {
      x.arp = [];
      x.mac = [];
    }
  // Names: the router's own ip host table, else a DNS query (not part of the walk).
  let dst = req.to.trim();
  let name: string | undefined;
  const dnsServer = d.host?.dns ?? d.extra.filter((x) => x.startsWith('ip name-server ')).flatMap((x) => x.slice(15).split(/\s+/))[0];
  if (req.kind === 'dns') {
    if (!dnsServer) return { error: `${d.name} has no DNS server set${d.kind === 'host' ? ' (ipconfig /dns <ip>, or DHCP option dns-server)' : ' (ip name-server <ip>)'}.` };
    name = dst;
    dst = dnsServer;
  } else if (!isIpv4(dst)) {
    const stat = d.extra.find((l) => l.toLowerCase().startsWith(`ip host ${dst.toLowerCase()} `));
    if (stat) dst = stat.split(' ')[3];
    else {
      if (!dnsServer) return { error: `"${req.to}" is not an IPv4 address and ${d.name} has no DNS server to look it up.` };
      const r = dnsQuery(st, d, dnsServer, dst, now);
      if (typeof r !== 'object') return { error: `${d.name} could not resolve "${req.to}" (${r === 'nx' ? 'no such name' : r}). Walk a DNS lookup to see why.` };
      name = req.to.trim();
      dst = r.a;
    }
  }
  const topo = def.topology;
  const linkOf = (a: string, ia: string, b: string, ib: string) => {
    const links = topo?.links ?? [];
    const end = (n: string, i: string) => (l: (typeof links)[number]) => (l.a === n && ifKey(l.aIf ?? '') === ifKey(i)) || (l.b === n && ifKey(l.bIf ?? '') === ifKey(i));
    const exact = links.find((l) => end(a, ia)(l) && end(b, ib)(l)) ?? links.find(end(a, ia));
    if (exact) return exact.id;
    const pair = links.filter((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
    return pair.length === 1 ? pair[0].id : undefined;
  };
  // The tables as they are before the walk, so the map can show what each device already knew.
  const initialTables: DeviceTable[] = [];
  for (const x of Object.values(st.devices)) {
    if (x.mac.length) initialTables.push({ device: x.name, table: 'MAC table', rows: x.mac.map((e) => `VLAN ${e.vlan}  ${e.mac}  ${shortName(e.port)}`) });
    if (x.arp.length) initialTables.push({ device: x.name, table: 'ARP cache', rows: x.arp.map((e) => `${e.ip}  ${e.mac}  ${shortName(e.iface)}`) });
    if (x.kind === 'router' || (x.kind === 'l3switch' && x.ipRouting)) initialTables.push({ device: x.name, table: 'Routing table', rows: routingTable(st, x).filter((r) => r.code !== 'L').map(routeText) });
  }
  const rec = new Recorder(linkOf);
  const res = walk(st, d, { dst, kind: req.kind, port: req.port, name, rec, now });
  const hops = rec.hops();
  save(id, st);
  const what = req.kind === 'ping' ? `Ping ${req.from} → ${req.to}${name ? ` (${dst})` : ''}` : req.kind === 'tcp' ? `TCP ${req.from} → ${req.to}${name ? ` (${dst})` : ''} port ${req.port ?? 80}` : `DNS ${req.from} asks ${dst} for ${name}`;
  // Where it went wrong: the last step that says why a packet stopped.
  const why = /goes nowhere|implicit "deny any"|denies the packet|has no route|drops it:|cannot send|is down|blocking|no tunnel here|no free outside|does not route|no DNS server|nothing on \S+ listens|refuses|does not exist|no subinterface/;
  let cause: { at: string; text: string } | undefined;
  for (const h of hops) {
    const sentence = h.action.split(/(?<=\.)\s+/).find((x) => why.test(x));
    if (sentence && !/ARP request and drops this packet/.test(sentence)) cause = { at: h.at, text: sentence };
  }
  const summary =
    res.outcome === 'ok'
      ? `It worked${res.tries > 1 ? ` on try ${res.tries}: the first packet was lost while a router resolved ARP` : ''}. ${hops.length} steps there and back.`
      : cause
        ? `It failed at ${cause.at}. ${cause.text}`
        : res.outcome === 'lost'
          ? `No answer after 3 tries. Follow the steps to the last device the packet reached and ask what that device did with it.`
          : `It failed. Follow the steps to see where.`;
  if (req.predict) markPredictions(hops);
  return {
    trace: { id: `walk-${now.toString(36)}`, title: what, hops, initialTables, source: 'sim', lab: id, summary, ok: res.outcome === 'ok' },
  };
}

const shortName = (n: string) => n.replace(/^GigabitEthernet/, 'Gi').replace(/^FastEthernet/, 'Fa').replace(/^Port-channel/, 'Po').replace(/^Ethernet/, 'Et');

/** Pick up to six steps where the learner fills in headers first: TTL after a router, the VLAN tag
 *  on a trunk, NAT's new source, and MAC addresses only once the walk has shown them. */
function markPredictions(hops: PacketTrace['hops']) {
  const seen = new Set<string>();
  let n = 0;
  hops.forEach((h, k) => {
    const prev = k > 0 ? hops[k - 1] : undefined;
    const fields: string[] = [];
    if (h.egress && h.headers.l3 && k > 0 && n < 6) {
      const routed = /tries to route it|builds a new frame/.test(h.action) && !/unreachable|Time Exceeded/.test(h.action);
      if (routed) {
        fields.push('l3.ttl');
        if (h.headers.l2?.srcMac && seen.has(h.headers.l2.srcMac)) fields.push('l2.srcMac');
        if (h.headers.l2?.dstMac && seen.has(h.headers.l2.dstMac)) fields.push('l2.dstMac');
      }
      if (/NAT, inside to outside/.test(h.action)) fields.push('l3.srcIp');
      if (/NAT, outside to inside/.test(h.action)) fields.push('l3.dstIp');
      if (/adds an 802\.1Q tag|native VLAN, so the frame leaves untagged/.test(h.action) && prev?.headers.l3) fields.push('l2.vlan');
    }
    if (fields.length) {
      h.predict = [...new Set(fields)];
      n++;
    }
    for (const m of [h.headers.l2?.srcMac, h.headers.l2?.dstMac]) if (m) seen.add(m);
  });
}

// ---------- wireless controller web GUI ----------

/** What the WLC's web GUI shows. Changes from the GUI run as the same CLI lines, so grading sees one model. */
export function wlcView(id: string, node: string) {
  const st = load(id);
  if (!st) return { error: 'The lab is not running.' };
  const d = st.devices[node];
  const w = d?.host?.wlc;
  if (!d || !w) return { error: `${node} is not a wireless controller.` };
  const now = Date.now();
  return {
    name: d.name,
    ip: d.host?.ip ?? '',
    mask: d.host?.mask ?? '',
    gw: d.host?.gw ?? '',
    mgmtVlan: w.ifaces.management?.vlan,
    version: '8.10.185.0',
    ifaces: Object.entries(w.ifaces)
      .filter(([n]) => n !== 'management')
      .map(([name, f]) => ({ name, ...f })),
    wlans: Object.entries(w.wlans)
      .sort((a, b) => +a[0] - +b[0])
      .map(([wid, x]) => ({ id: Number(wid), ...x, pskKey: x.pskKey ? '********' : undefined, hasKey: !!x.pskKey })),
    radius: Object.entries(w.radius)
      .sort((a, b) => +a[0] - +b[0])
      .map(([idx, r]) => ({ index: Number(idx), ip: r.ip, port: r.port })),
    aps: apsOf(st, d, now).map(({ ap, joined }) => ({ name: ap.name, ip: ap.host?.ip ?? '', mac: ap.ifaces[0].mac, joined })),
    unsaved: w.saved !== JSON.stringify({ ...w, saved: undefined }),
  };
}

/** Apply GUI changes as WLC CLI lines; stops at the first line the controller refuses. */
export function wlcApply(id: string, node: string, lines: string[]) {
  const st = load(id);
  if (!st) return { error: 'The lab is not running.' };
  const d = st.devices[node];
  if (!d?.host?.wlc) return { error: `${node} is not a wireless controller.` };
  const ran: string[] = [];
  let error: string | undefined;
  let message: string | undefined;
  for (const l of lines.slice(0, 40)) {
    const out = wlcLine(st, d, String(l).slice(0, 300), Date.now()).trim();
    ran.push(l);
    if (/^Configuration Saved/.test(out)) message = 'Configuration saved.';
    else if (out) {
      error = out.replace(/^Request failed:\s*/, '');
      break;
    }
  }
  save(id, st);
  return { ran, error, message, view: wlcView(id, node) };
}

// ---------- automation host: files, and Python's requests / netmiko (Python itself runs in the browser) ----------

function devOf(id: string, node: string) {
  const st = load(id);
  if (!st) return { error: 'The lab is not running.' } as const;
  const d = st.devices[node];
  if (!d?.host?.dev) return { error: `${node} is not an automation host.` } as const;
  return { st, d, ds: d.host.dev } as const;
}

export function devFiles(id: string, node: string) {
  const r = devOf(id, node);
  if ('error' in r) return r;
  return { files: Object.entries(r.ds.files).sort(([a], [b]) => a.localeCompare(b)).map(([name, content]) => ({ name, content })) };
}

export function devSave(id: string, node: string, name: string, content: string | null) {
  const r = devOf(id, node);
  if ('error' in r) return r;
  if (!/^[\w][\w.-]{0,39}$/.test(name)) return { error: 'File names use letters, digits, dot, dash and underscore (up to 40).' };
  if (content === null) delete r.ds.files[name];
  else {
    if (content.length > 64_000) return { error: 'That file is too big for this lab (64 KB).' };
    if (!(name in r.ds.files) && Object.keys(r.ds.files).length >= 60) return { error: 'Too many files: delete some first.' };
    r.ds.files[name] = content;
  }
  save(id, r.st);
  return devFiles(id, node);
}

const cfgExec = (st: SimState) => (dev: string, lines: string[]) => {
  const s = newSession(dev, 'config');
  for (const l of [...lines, 'end']) execLine(st, s, l);
  return '';
};

export function devHttp(id: string, node: string, req: { method: string; url: string; headers?: Record<string, string>; body?: string; user?: string }) {
  const r = devOf(id, node);
  if ('error' in r) return r;
  const out = httpRequest(r.st, r.d, req, Date.now(), cfgExec(r.st));
  save(id, r.st);
  return out;
}

/** netmiko-style: log in over SSH, then run show commands or a config set. */
export function devSsh(id: string, node: string, req: { host: string; username: string; password: string; commands: string[]; config?: boolean }) {
  const r = devOf(id, node);
  if ('error' in r) return r;
  const now = Date.now();
  const login = sshLogin(r.st, r.d, String(req.host), String(req.username), String(req.password), now);
  if (!login.ok) return { error: login.kind === 'auth' ? `netmiko.exceptions.NetmikoAuthenticationException: ${login.msg}` : `netmiko.exceptions.NetmikoTimeoutException: TCP connection to device failed. ${login.msg}` };
  const t = login.target;
  const cmds = (req.commands ?? []).map(String).slice(0, 200);
  let output = '';
  if (req.config) {
    const s = newSession(t.name, 'priv');
    for (const l of ['configure terminal', ...cmds, 'end']) {
      const o = execLine(r.st, s, l, now).out;
      output += `${prompt(r.st, s).replace(/#$/, '')}#${l}\n${o}`;
    }
  } else for (const c of cmds) output += execLine(r.st, newSession(t.name, 'priv'), c, now).out;
  save(id, r.st);
  return { output, prompt: `${t.hostname}#` };
}
