// An automation host for the config-management labs: a Linux-style shell with Ansible (inventory, ad-hoc
// commands, playbooks with the common cisco.ios modules) that reaches the simulated devices over SSH.
// A teaching model: the modules, output and errors follow real Ansible closely, but it is not Ansible.
import { parse as parseYaml } from 'yaml';
import type { Device, SimState } from './model.js';
import { isIp } from './model.js';
import { execLine, newSession, runningConfig, sshLogin, type Session } from './cli.js';
import { curl, serialOf, varLine } from './apps.js';

export interface DevState {
  files: Record<string, string>;
  log: string[]; // one line per run, for grading: "ansible-playbook vlans.yml: SW1 ok=2 changed=1 unreachable=0 failed=0"
  cwd?: string;
}

export const DEV_FILES: Record<string, string> = {
  'inventory.ini': `# Ansible inventory: who to manage, and how to reach them
[switches]
SW1 ansible_host=10.10.10.2
SW2 ansible_host=10.10.10.3

[switches:vars]
ansible_connection=ansible.netcommon.network_cli
ansible_network_os=cisco.ios.ios
ansible_user=admin
ansible_password=Labpane1
`,
  'ansible.cfg': `[defaults]
inventory = inventory.ini
host_key_checking = False
`,
  'show_version.yml': `---
# Example playbook: run a show command on every switch and print the first lines.
- name: Read the software version
  hosts: switches
  gather_facts: false
  tasks:
    - name: Run show version
      cisco.ios.ios_command:
        commands:
          - show version
      register: ver

    - name: Print it
      ansible.builtin.debug:
        var: ver.stdout_lines[0][0]
`,
  'api_inventory.py': `# Example Python script: ask the controller for its device list.
# Press Run (above the editor). Python runs in your browser; requests and netmiko reach the lab.
import requests

BASE = "https://10.10.10.50/api/v1"
auth = requests.post(f"{BASE}/auth/token", auth=("devnet", "Labpane1"), verify=False)
token = auth.json()["Token"]

r = requests.get(f"{BASE}/network-device", headers={"X-Auth-Token": token}, verify=False)
for dev in r.json()["response"]:
    print(dev["hostname"], dev["managementIpAddress"], dev["reachabilityStatus"])
`,
};

export const newDevState = (): DevState => ({ files: { ...DEV_FILES }, log: [] });

const stars = (title: string) => `${title} ${'*'.repeat(Math.max(3, 78 - title.length))}`;

// ---------- inventory ----------

interface Inv {
  groups: Record<string, string[]>;
  hostVars: Record<string, Record<string, string>>;
  groupVars: Record<string, Record<string, string>>;
}

function parseInventory(text: string): Inv {
  const inv: Inv = { groups: { all: [], ungrouped: [] }, hostVars: {}, groupVars: {} };
  let sec = 'ungrouped';
  let kind = 'hosts' as 'hosts' | 'vars' | 'children';
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s[#;].*$/, '').trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const m = /^\[([^\]:]+)(?::(vars|children))?\]$/.exec(line);
    if (m) {
      sec = m[1];
      kind = (m[2] ?? 'hosts') as typeof kind;
      if (kind === 'hosts') inv.groups[sec] ??= [];
      continue;
    }
    if (kind === 'vars') {
      const [k, ...v] = line.split('=');
      (inv.groupVars[sec] ??= {})[k.trim()] = v.join('=').trim();
      continue;
    }
    if (kind === 'children') {
      inv.groups[sec] = [...new Set([...(inv.groups[sec] ?? []), ...(inv.groups[line] ?? [])])];
      continue;
    }
    const [host, ...kvs] = line.split(/\s+/);
    inv.groups[sec] = [...new Set([...(inv.groups[sec] ?? []), host])];
    if (!inv.groups.all.includes(host)) inv.groups.all.push(host);
    const hv = (inv.hostVars[host] ??= {});
    for (const kv of kvs) {
      const [k, ...v] = kv.split('=');
      if (k && v.length) hv[k] = v.join('=');
    }
  }
  inv.groups.ungrouped = inv.groups.ungrouped.filter((h) => !Object.entries(inv.groups).some(([g, hs]) => g !== 'all' && g !== 'ungrouped' && hs.includes(h)));
  return inv;
}

function hostVarsOf(inv: Inv, host: string) {
  const v: Record<string, string> = { ...(inv.groupVars.all ?? {}) };
  for (const [g, hs] of Object.entries(inv.groups)) if (g !== 'all' && hs.includes(host)) Object.assign(v, inv.groupVars[g] ?? {});
  return { ...v, ...(inv.hostVars[host] ?? {}), inventory_hostname: host };
}

function resolvePattern(inv: Inv, pattern: string): string[] {
  const out: string[] = [];
  for (const p of pattern.split(/[,:]/).map((x) => x.trim()).filter(Boolean)) {
    if (p === 'all' || p === '*') out.push(...inv.groups.all);
    else if (inv.groups[p]) out.push(...inv.groups[p]);
    else if (inv.groups.all.includes(p)) out.push(p);
  }
  return [...new Set(out)];
}

function inventoryFile(ds: DevState, args: string[]) {
  const i = args.findIndex((a) => a === '-i' || a === '--inventory');
  if (i >= 0) return args[i + 1];
  const cfg = ds.files['ansible.cfg'] ?? '';
  return /^\s*inventory\s*=\s*(\S+)/m.exec(cfg)?.[1] ?? 'inventory.ini';
}

// ---------- templating ----------

function lookup(vars: Record<string, unknown>, expr: string): unknown {
  const parts = expr.trim().match(/[A-Za-z_][\w]*|\[\d+\]|\['[^']*'\]|\["[^"]*"\]/g) ?? [];
  let cur: unknown = vars;
  for (const p of parts) {
    if (cur == null) return undefined;
    const key = p.startsWith('[') ? p.slice(1, -1).replace(/^['"]|['"]$/g, '') : p;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

class UndefinedVar extends Error {}

function template(v: unknown, vars: Record<string, unknown>): unknown {
  if (typeof v === 'string') {
    const whole = /^\{\{\s*([^}]+?)\s*\}\}$/.exec(v);
    if (whole) {
      const r = lookup(vars, whole[1]);
      if (r === undefined) throw new UndefinedVar(`'${whole[1].split(/[.[]/)[0]}' is undefined`);
      return r;
    }
    return v.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, e) => {
      const r = lookup(vars, e);
      if (r === undefined) throw new UndefinedVar(`'${String(e).split(/[.[]/)[0]}' is undefined`);
      return typeof r === 'object' ? JSON.stringify(r) : String(r);
    });
  }
  if (Array.isArray(v)) return v.map((x) => template(x, vars));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, template(x, vars)]));
  return v;
}

// ---------- connection and modules ----------

type Conn = { ok: true; target: Device } | { ok: false; unreachable: boolean; msg: string };

function connect(st: SimState, ctl: Device, hv: Record<string, string>, now: number): Conn {
  const connType = hv.ansible_connection ?? 'ssh';
  if (!/network_cli$/.test(connType))
    return { ok: false, unreachable: true, msg: `Failed to connect to the host via ssh: the device is a network device, but ansible_connection is ${connType}. Use ansible.netcommon.network_cli.` };
  if (!/(^|\.)ios$/.test(hv.ansible_network_os ?? '')) return { ok: false, unreachable: false, msg: 'Unable to automatically determine host network os. Please manually configure ansible_network_os value for this host' };
  const ip = hv.ansible_host ?? hv.inventory_hostname;
  if (!isIp(ip)) return { ok: false, unreachable: true, msg: `Failed to connect to the host via ssh: Could not resolve hostname ${ip}: Name or service not known (set ansible_host to its IP address)` };
  if (!hv.ansible_user || !hv.ansible_password) return { ok: false, unreachable: true, msg: 'ssh connection failed: no ansible_user / ansible_password for this host' };
  const r = sshLogin(st, ctl, ip, hv.ansible_user, hv.ansible_password, now);
  if (!r.ok) return { ok: false, unreachable: true, msg: r.msg };
  return r;
}

interface ModResult {
  changed?: boolean;
  failed?: boolean;
  msg?: string;
  data?: Record<string, unknown>; // what register stores
  show?: string; // what debug prints
}

const asList = (x: unknown): unknown[] => (x == null ? [] : Array.isArray(x) ? x : [x]);

/** Run config lines (under optional parents) and report whether the running-config changed. */
function applyConfig(st: SimState, d: Device, lines: string[], check: boolean, now: number): ModResult {
  // VLANs live in vlan.dat, not in the running-config: compare both.
  const state = () => runningConfig(st, st.devices[d.name], false) + execLine(st, newSession(d.name, 'priv'), 'show vlan brief', now).out;
  const before = state();
  const snap = check ? JSON.stringify(d) : '';
  const s: Session = newSession(d.name, 'priv');
  const errs: string[] = [];
  for (const l of ['configure terminal', ...lines, 'end']) {
    const out = execLine(st, s, l, now).out;
    if (/^\s*%/m.test(out) && !/^\s*% (Warning|Applying)/m.test(out)) errs.push(`${l.trim()}: ${out.trim().split('\n').find((x) => x.trim().startsWith('%'))?.trim()}`);
  }
  const after = state();
  if (check) st.devices[d.name] = JSON.parse(snap);
  if (errs.length) return { failed: true, msg: errs.join('; ') };
  const changed = before !== after;
  const updates = lines.filter((l) => !before.split('\n').some((x) => x.trim() === l.trim()));
  return { changed, data: { changed, updates: changed ? updates : [], commands: changed ? updates : [] } };
}

const MODULES = ['ping', 'ios_command', 'ios_config', 'ios_vlans', 'ios_interfaces', 'ios_facts', 'debug'] as const;
type Mod = (typeof MODULES)[number];
function moduleName(key: string): Mod | undefined {
  const short = key.replace(/^(ansible\.builtin|ansible\.netcommon|cisco\.ios)\./, '');
  return (MODULES as readonly string[]).includes(short) ? (short as Mod) : undefined;
}

function runModule(st: SimState, d: Device, mod: Mod, args: Record<string, any>, check: boolean, now: number, vars: Record<string, unknown>): ModResult {
  switch (mod) {
    case 'ping':
      return { data: { ping: 'pong' }, show: '"ping": "pong"' };
    case 'ios_command': {
      const cmds = asList(args.commands).map(String);
      if (!cmds.length) return { failed: true, msg: 'missing required arguments: commands' };
      const stdout: string[] = [];
      for (const c of cmds) {
        if (/^\s*(conf|configure)\b/.test(c)) return { failed: true, msg: 'ios_command does not support running config mode commands. Please use ios_config instead' };
        const out = execLine(st, newSession(d.name, 'priv'), c, now).out.replace(/\s+$/, '');
        if (/^\s*% (Invalid|Incomplete|Ambiguous)/m.test(out)) return { failed: true, msg: `${c}\r\n${out}` };
        stdout.push(out);
      }
      return { data: { changed: false, stdout, stdout_lines: stdout.map((o) => o.split('\n')) } };
    }
    case 'ios_config': {
      const parents = asList(args.parents).map(String);
      const lines = asList(args.lines ?? args.commands).map(String);
      if (!lines.length && !args.src) return { failed: true, msg: 'one of the following is required: lines, src' };
      const r = applyConfig(st, d, [...parents, ...lines], check, now);
      if (!r.failed && !check && (args.save_when === 'always' || (args.save_when === 'modified' && r.changed))) execLine(st, newSession(d.name, 'priv'), 'copy running-config startup-config', now);
      return r;
    }
    case 'ios_vlans': {
      const state = String(args.state ?? 'merged');
      const cfg = asList(args.config) as { vlan_id?: number; name?: string; shutdown?: string }[];
      if (!['merged', 'deleted', 'replaced'].includes(state)) return { failed: true, msg: `state ${state} is not supported in this lab (use merged, replaced or deleted)` };
      const lines: string[] = [];
      for (const v of cfg) {
        if (!v || !Number.isInteger(Number(v.vlan_id))) return { failed: true, msg: 'config: each entry needs vlan_id' };
        if (state === 'deleted') lines.push(`no vlan ${v.vlan_id}`);
        else lines.push(`vlan ${v.vlan_id}`, ...(v.name ? [`name ${v.name}`] : []), ...(v.shutdown === 'enabled' ? ['shutdown'] : []), 'exit');
      }
      return applyConfig(st, d, lines, check, now);
    }
    case 'ios_interfaces': {
      const cfg = asList(args.config) as { name?: string; description?: string; enabled?: boolean }[];
      const lines: string[] = [];
      for (const f of cfg) {
        if (!f?.name) return { failed: true, msg: 'config: each entry needs name' };
        lines.push(`interface ${f.name}`);
        if (f.description !== undefined) lines.push(`description ${f.description}`);
        if (f.enabled !== undefined) lines.push(f.enabled ? 'no shutdown' : 'shutdown');
        lines.push('exit');
      }
      return applyConfig(st, d, lines, check, now);
    }
    case 'ios_facts': {
      const ver = execLine(st, newSession(d.name, 'priv'), 'show version', now).out;
      const facts = {
        ansible_net_hostname: d.hostname,
        ansible_net_model: d.model,
        ansible_net_version: /Version ([^,\s]+)/.exec(ver)?.[1] ?? '',
        ansible_net_serialnum: serialOf(d),
      };
      Object.assign(vars, facts);
      return { data: { ansible_facts: facts } };
    }
    case 'debug': {
      if (args.var !== undefined) {
        const r = lookup(vars, String(args.var));
        return { show: `"${args.var}": ${r === undefined ? '"VARIABLE IS NOT DEFINED!"' : JSON.stringify(r, null, 4).replace(/\n/g, '\n    ')}` };
      }
      return { show: `"msg": ${JSON.stringify(args.msg ?? 'Hello world!', null, 4).replace(/\n/g, '\n    ')}` };
    }
  }
}

// ---------- ansible and ansible-playbook ----------

type Recap = { ok: number; changed: number; unreachable: number; failed: number; skipped: number };

function recapLines(recap: Record<string, Recap>) {
  return Object.entries(recap).map(
    ([h, r]) => `${h.padEnd(27)}: ok=${String(r.ok).padEnd(4)} changed=${String(r.changed).padEnd(4)} unreachable=${String(r.unreachable).padEnd(4)} failed=${String(r.failed).padEnd(4)} skipped=${String(r.skipped).padEnd(4)} rescued=0    ignored=0`,
  );
}

function playbook(st: SimState, ctl: Device, ds: DevState, args: string[], now: number): string {
  const file = args.find((a, i) => !a.startsWith('-') && !['-i', '-l', '--limit', '--inventory', '-e'].includes(args[i - 1] ?? ''));
  if (!file) return 'usage: ansible-playbook [-i INVENTORY] [-l LIMIT] [--check] [-v] playbook.yml\n';
  const check = args.includes('--check') || args.includes('-C');
  const verbose = args.some((a) => /^-v+$/.test(a));
  const li = args.findIndex((a) => a === '-l' || a === '--limit');
  const limit = li >= 0 ? args[li + 1] : undefined;
  const invName = inventoryFile(ds, args);
  if (!ds.files[file]) return `ERROR! the playbook: ${file} could not be found\n`;
  if (!ds.files[invName]) return `[WARNING]: Unable to parse ${invName} as an inventory source\n[WARNING]: No inventory was parsed, only implicit localhost is available\nERROR! No hosts matched (create ${invName})\n`;
  const inv = parseInventory(ds.files[invName]);
  let plays: any;
  try {
    plays = parseYaml(ds.files[file]);
  } catch (e: any) {
    const pos = e.linePos?.[0];
    return `ERROR! We were unable to read either as JSON nor YAML, these are the errors we got from each:\nSyntax Error while loading YAML.\n  ${String(e.message).split('\n')[0]}\n\nThe error appears to be in '/home/admin/${file}'${pos ? `: line ${pos.line}, column ${pos.col}` : ''}, but may\nbe elsewhere in the file depending on the exact syntax problem.\n(Indentation counts in YAML: use spaces, two per level, and a space after every "-" and ":".)\n`;
  }
  if (!Array.isArray(plays)) return `ERROR! A playbook must be a list of plays, got a ${plays === null ? 'empty file' : typeof plays} instead\n\nThe error appears to be in '/home/admin/${file}'\n`;
  const out: string[] = [];
  const recap: Record<string, Recap> = {};
  const vars: Record<string, Record<string, unknown>> = {};
  for (const play of plays) {
    if (!play || typeof play !== 'object' || !('hosts' in play)) return out.join('\n') + `\nERROR! 'hosts' is required in a play\n`;
    let hosts = resolvePattern(inv, String(play.hosts));
    if (limit) hosts = hosts.filter((h) => resolvePattern(inv, limit).includes(h));
    out.push(stars(`PLAY [${play.name ?? play.hosts}]`), '');
    if (!hosts.length) {
      out.push('skipping: no hosts matched', '');
      continue;
    }
    const tasks = asList(play.tasks) as Record<string, any>[];
    for (const t of tasks) {
      const key = Object.keys(t).find((k) => !['name', 'register', 'when', 'tags', 'vars', 'ignore_errors', 'loop'].includes(k));
      if (!key) return out.join('\n') + `\nERROR! no module/action detected in task.\n\nThe error appears to be in '/home/admin/${file}': task ${JSON.stringify(t.name ?? '')}\n`;
      if (!moduleName(key)) return out.join('\n') + `\nERROR! couldn't resolve module/action '${key}'. This often indicates a misspelling, missing collection, or incorrect module path.\n\nThe error appears to be in '/home/admin/${file}': task ${JSON.stringify(t.name ?? key)}\n(This lab knows: ${MODULES.map((m) => (m === 'ping' || m === 'debug' ? `ansible.builtin.${m}` : `cisco.ios.${m}`)).join(', ')})\n`;
    }
    const alive = new Set(hosts);
    const conns: Record<string, Conn> = {};
    for (const h of hosts) {
      recap[h] ??= { ok: 0, changed: 0, unreachable: 0, failed: 0, skipped: 0 };
      vars[h] ??= { ...hostVarsOf(inv, h) };
      Object.assign(vars[h], play.vars ?? {});
    }
    for (const t of tasks) {
      const key = Object.keys(t).find((k) => !['name', 'register', 'when', 'tags', 'vars', 'ignore_errors', 'loop'].includes(k))!;
      const mod = moduleName(key)!;
      out.push(stars(`TASK [${t.name ?? key}]`));
      for (const h of hosts) {
        if (!alive.has(h)) continue;
        const hv = vars[h] as Record<string, any>;
        if (mod !== 'debug') {
          conns[h] ??= connect(st, ctl, hv as Record<string, string>, now);
          const c = conns[h];
          if (!c.ok) {
            out.push(`fatal: [${h}]: ${c.unreachable ? 'UNREACHABLE' : 'FAILED'}! => {"changed": false, "msg": ${JSON.stringify(c.msg)}${c.unreachable ? ', "unreachable": true' : ''}}`);
            recap[h][c.unreachable ? 'unreachable' : 'failed']++;
            alive.delete(h);
            continue;
          }
        }
        let r: ModResult;
        try {
          if (t.when !== undefined) {
            const cond = String(t.when).trim();
            const neg = /^not\s+/.test(cond);
            const val = lookup(hv, cond.replace(/^not\s+/, ''));
            if (neg ? !!val : !val) {
              out.push(`skipping: [${h}]`);
              recap[h].skipped++;
              continue;
            }
          }
          const a = template(t[key] ?? {}, hv) as Record<string, any>;
          const target = mod === 'debug' ? ctl : (conns[h] as { target: Device }).target;
          r = runModule(st, st.devices[target.name] ?? target, mod, typeof a === 'object' && a ? a : { msg: a }, check, now, hv);
        } catch (e: any) {
          r = { failed: true, msg: e instanceof UndefinedVar ? `The task includes an option with an undefined variable. The error was: ${e.message}` : String(e?.message ?? e) };
        }
        if (r.failed) {
          out.push(`fatal: [${h}]: FAILED! => {"changed": false, "msg": ${JSON.stringify(r.msg)}}`);
          recap[h].failed++;
          if (!t.ignore_errors) alive.delete(h);
          continue;
        }
        if (t.register) hv[t.register] = { ...(r.data ?? {}), changed: !!r.changed, failed: false };
        const status = r.changed ? 'changed' : 'ok';
        recap[h].ok++;
        if (r.changed) recap[h].changed++;
        if (r.show) out.push(`${status}: [${h}] => {\n    ${r.show}\n}`);
        else if (verbose && r.data) out.push(`${status}: [${h}] => ${JSON.stringify(r.data)}`);
        else out.push(`${status}: [${h}]`);
      }
      out.push('');
    }
  }
  out.push(stars('PLAY RECAP'), ...recapLines(recap), '');
  ds.log.push(...Object.entries(recap).map(([h, r]) => `${new Date(now).toISOString().slice(11, 19)}  ansible-playbook ${file}${check ? ' --check' : ''}: ${h} ok=${r.ok} changed=${r.changed} unreachable=${r.unreachable} failed=${r.failed}`));
  if (ds.log.length > 300) ds.log.splice(0, ds.log.length - 300);
  return (check ? '(check mode: nothing is changed on the devices)\n\n' : '') + out.join('\n') + '\n';
}

function adhoc(st: SimState, ctl: Device, ds: DevState, args: string[], now: number): string {
  const pattern = args.find((a, i) => !a.startsWith('-') && !['-m', '-a', '-i', '--inventory'].includes(args[i - 1] ?? ''));
  if (!pattern) return 'usage: ansible <host-pattern> -m <module> [-a "args"]\n';
  const mi = args.indexOf('-m');
  const ai = args.indexOf('-a');
  const modKey = mi >= 0 ? args[mi + 1] : 'command';
  const mod = moduleName(modKey ?? '');
  if (!mod) return `ERROR! couldn't resolve module/action '${modKey}'. Ad-hoc commands here know: ping, cisco.ios.ios_command, cisco.ios.ios_facts\n`;
  const invName = inventoryFile(ds, args);
  const inv = parseInventory(ds.files[invName] ?? '');
  const hosts = resolvePattern(inv, pattern);
  if (!hosts.length) return `[WARNING]: Could not match supplied host pattern, ignoring: ${pattern}\n[WARNING]: No hosts matched, nothing to do\n`;
  // -a "commands='show vlan brief'" or -a "commands=show clock"
  const a: Record<string, unknown> = {};
  if (ai >= 0) for (const m of (args[ai + 1] ?? '').matchAll(/(\w+)=('[^']*'|"[^"]*"|\S+)/g)) a[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  if (a.commands) a.commands = String(a.commands).split(/\s*,\s*/);
  const out: string[] = [];
  for (const h of hosts) {
    const hv = hostVarsOf(inv, h);
    const c = connect(st, ctl, hv, now);
    if (!c.ok) {
      out.push(`${h} | ${c.unreachable ? 'UNREACHABLE' : 'FAILED'}! => {\n    "changed": false,\n    "msg": ${JSON.stringify(c.msg)}${c.unreachable ? ',\n    "unreachable": true' : ''}\n}`);
      ds.log.push(`${new Date(now).toISOString().slice(11, 19)}  ansible ${pattern} -m ${modKey}: ${h} ${c.unreachable ? 'UNREACHABLE' : 'FAILED'}`);
      continue;
    }
    const r = runModule(st, c.target, mod, a, false, now, { ...hv });
    if (r.failed) out.push(`${h} | FAILED! => {\n    "changed": false,\n    "msg": ${JSON.stringify(r.msg)}\n}`);
    else out.push(`${h} | SUCCESS => ${JSON.stringify(mod === 'ping' ? { changed: false, ping: 'pong' } : r.data, null, 4)}`);
    ds.log.push(`${new Date(now).toISOString().slice(11, 19)}  ansible ${pattern} -m ${modKey}: ${h} ${r.failed ? 'FAILED' : 'SUCCESS'}`);
  }
  return out.join('\n') + '\n';
}

const MODULE_DOC: Record<string, string> = {
  ios_command: 'cisco.ios.ios_command: run show commands.\n  commands: list of commands (required)\nReturns stdout (list) and stdout_lines (list of lists). Never "changed".',
  ios_config: 'cisco.ios.ios_config: send configuration lines; only the lines missing from the running-config are sent.\n  lines: list of config lines\n  parents: the section they go under, e.g. "interface Gi0/1"\n  save_when: never (default) | modified | always',
  ios_vlans: 'cisco.ios.ios_vlans: manage VLANs as data.\n  config: list of {vlan_id, name}\n  state: merged (default) | replaced | deleted',
  ios_interfaces: 'cisco.ios.ios_interfaces: interface descriptions and admin state.\n  config: list of {name, description, enabled}\n  state: merged',
  ios_facts: 'cisco.ios.ios_facts: gather hostname, model, version and serial as ansible_net_* variables.',
  ping: 'ansible.builtin.ping: log in and answer "pong". Proves the connection and credentials work.',
  debug: 'ansible.builtin.debug: print a message (msg) or a variable (var).',
};

// ---------- the shell ----------

export function devPrompt(d: Device, ds: DevState) {
  return `admin@${d.name.toLowerCase()}:~$ `;
}

export function devLine(st: SimState, d: Device, line: string, now: number): string {
  const ds = d.host!.dev!;
  const words = line.trim().match(/"[^"]*"|'[^']*'|\S+/g)?.map((w) => w) ?? [];
  if (!words.length) return '';
  const unq = words.map((w) => w.replace(/^(['"])(.*)\1$/, '$2'));
  const cmd = unq[0];
  const args = unq.slice(1);
  switch (cmd) {
    case 'help':
    case '?':
      return [
        'Automation host (teaching model of a Linux box with Ansible and Python)',
        '  ls, cat <file>                    list and read files (edit them in the Files view above the console)',
        '  ansible <pattern> -m ping         test that Ansible can log in to the devices',
        '  ansible <pattern> -m cisco.ios.ios_command -a "commands=\'show vlan brief\'"',
        '  ansible-inventory --graph         the inventory as a tree',
        '  ansible-playbook <file.yml> [--check] [-l SW1] [-v]',
        '  ansible-doc <module>              short help for a module (ios_config, ios_vlans, ...)',
        '  ansiblelog                        what has run here (used for grading)',
        '  curl -k -H "X-Auth-Token: $TOKEN" https://10.10.10.50/api/v1/...   call the controller API',
        '  python3 <file.py>                 Python runs in your browser: open the file in Files and press Run',
        '',
      ].join('\n');
    case 'ls':
      return Object.keys(ds.files).sort().join('  ') + '\n';
    case 'cat': {
      if (!args[0]) return 'cat: missing file operand\n';
      const f = ds.files[args[0]];
      return f === undefined ? `cat: ${args[0]}: No such file or directory\n` : f.endsWith('\n') ? f : f + '\n';
    }
    case 'pwd':
      return '/home/admin\n';
    case 'whoami':
      return 'admin\n';
    case 'nano':
    case 'vi':
    case 'vim':
      return `${cmd}: this lab edits files in the Files view (button above the console). Open ${args[0] ?? 'a file'} there, change it and press Save.\n`;
    case 'rm':
      if (!args[0] || !ds.files[args[0]]) return `rm: cannot remove '${args[0] ?? ''}': No such file or directory\n`;
      delete ds.files[args[0]];
      return '';
    case 'python':
    case 'python3':
      return args[0]
        ? `Python runs in your browser in this lab: open ${args[0]} in the Files view and press Run. (requests and netmiko reach the lab devices from this host.)\n`
        : 'Python runs in your browser in this lab: open or create a .py file in the Files view and press Run.\n';
    case 'ansiblelog':
      return ds.log.length ? ds.log.join('\n') + '\n' : 'Nothing has run yet.\n';
    case 'ansible':
      if (args[0] === '--version') return 'ansible [core 2.17.5] (Labpane teaching model)\n  config file = /home/admin/ansible.cfg\n  collections: cisco.ios, ansible.netcommon\n';
      return adhoc(st, d, ds, args, now);
    case 'ansible-playbook':
      return playbook(st, d, ds, args, now);
    case 'ansible-inventory': {
      const inv = parseInventory(ds.files[inventoryFile(ds, args)] ?? '');
      if (args.includes('--graph')) {
        const out = ['@all:'];
        for (const [g, hs] of Object.entries(inv.groups)) if (g !== 'all' && hs.length) out.push(`  |--@${g}:`, ...hs.map((h) => `  |  |--${h}`));
        return out.join('\n') + '\n';
      }
      const hostvars = Object.fromEntries(inv.groups.all.map((h) => [h, hostVarsOf(inv, h)]));
      return JSON.stringify({ _meta: { hostvars }, ...Object.fromEntries(Object.entries(inv.groups).filter(([, hs]) => hs.length).map(([g, hs]) => [g, { hosts: hs }])) }, null, 4) + '\n';
    }
    case 'ansible-doc': {
      const m = moduleName(args[0] ?? '');
      return m ? MODULE_DOC[m] + '\n' : `usage: ansible-doc <module>. Modules here: ${Object.keys(MODULE_DOC).join(', ')}\n`;
    }
    case 'clear':
      return '\x1b[2J\x1b[H';
    case 'curl': {
      const r = curl(st, d, line, now, (dev, lines) => {
        const s = newSession(dev, 'config');
        for (const l of [...lines, 'end']) execLine(st, s, l, now);
        return '';
      });
      return r ?? 'curl: this host only reaches REST APIs (try https://10.10.10.50/api/v1/...)\n';
    }
    case 'export':
    case 'set':
    case 'echo':
    case 'env':
      return varLine(d, line) ?? '';
    default:
      return `${cmd}: command not found (type help)\n`;
  }
}
