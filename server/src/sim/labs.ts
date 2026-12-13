// Simulator labs: definitions in content/labs-sim/<id>.json, running state in SQLite, terminals over the same
// websocket protocol as the containerlab helper (so the Lab tab, the tutor and the auto-checks work unchanged).
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { db } from '../db.js';
import type { Topology } from '../types.js';
import { newDevice, parseIfName, findIface, type SimState, type DeviceKind } from './model.js';
import { ospfUpdate } from './ospf.js';
import { drainLogs } from './net.js';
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
    role?: 'api' | 'wlc' | 'ap' | 'dev'; user?: string; pass?: string; mgmtVlan?: number; wlc?: string }>;
  links: [string, string, string, string][]; // devA, ifA, devB, ifB (short names are fine)
  run?: [string, string][]; // [device, exec command] run after the configs, e.g. a PC pinging to leave a port err-disabled
  topology?: Topology;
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
    }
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

const cache = new Map<string, SimState>();
const bus = new EventEmitter();
bus.setMaxListeners(200);

function load(id: string): SimState | undefined {
  if (cache.has(id)) return cache.get(id);
  const row = db.prepare('SELECT state FROM sim_labs WHERE id = ?').get(id) as { state: string } | undefined;
  if (!row) return undefined;
  const st = JSON.parse(row.state) as SimState;
  cache.set(id, st);
  return st;
}
function save(id: string, st: SimState) {
  cache.set(id, st);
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
  return [...simDefs().values()].map((def) => {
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
    bus.emit(`reset:${id}`);
    return { ok: true, nodes: Object.fromEntries(Object.keys(st.devices).map((n) => [n, 'running'])) };
  } catch (e: any) {
    return { ok: false, error: String(e?.message ?? e) };
  }
}

export function simDestroy(id: string): { ok: boolean; output?: string; error?: string } {
  cache.delete(id);
  db.prepare('DELETE FROM sim_labs WHERE id = ?').run(id);
  bus.emit(`reset:${id}`);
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
  for (const [dev, lines] of Object.entries(logs)) bus.emit(`log:${id}:${dev}`, lines);
}

// ---------- terminal line discipline ----------

export interface SimShell {
  write(data: Buffer | string): void;
  resize(cols: number, rows: number): void;
  close(): void;
}

export function simShell(id: string, node: string, on: { data: (b: Buffer) => void; exit: (info: { code?: number; error?: string }) => void }): SimShell {
  const send = (s: string) => on.data(Buffer.from(s.replace(/\r?\n/g, '\r\n'), 'utf8'));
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
  const st = () => load(id);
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
    bus.off(`log:${id}:${node}`, onLog);
    bus.off(`reset:${id}`, onReset);
    on.exit({ code: 0 });
  };
  bus.on(`log:${id}:${node}`, onLog);
  bus.on(`reset:${id}`, onReset);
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
      bus.off(`log:${id}:${node}`, onLog);
      bus.off(`reset:${id}`, onReset);
    },
  };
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
