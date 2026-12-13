// Two lab appliances that run on simulator "hosts":
//  - a network controller with a small REST API (for the automation labs), reached with curl from a PC;
//  - a wireless LAN controller with an AireOS-style CLI, and access points that join it over the network.
// Both are teaching models: the commands and JSON shapes follow the real products' ideas, not their exact output.
import { findIface, isIp, parseIfName, type Device, type SimState } from './model.js';
import { probe, tcpConnect, vlanExists } from './net.js';

// ---------- shared ----------

export interface ApiState {
  user: string;
  pass: string;
  tokens: string[];
  log: string[]; // "POST /api/v1/auth/token 200"
}
export interface WlcIface {
  vlan: number;
  ip?: string;
  mask?: string;
  gw?: string;
}
export interface Wlan {
  profile: string;
  ssid: string;
  iface: string;
  enabled: boolean;
  broadcast: boolean;
  wpa: boolean;
  wpa2: boolean;
  wpa3: boolean;
  psk: boolean;
  pskKey?: string;
  dot1x: boolean;
  sae: boolean;
  radius: number[];
}
export interface WlcState {
  ifaces: Record<string, WlcIface>;
  wlans: Record<string, Wlan>;
  radius: Record<string, { ip: string; port: number; secret: string }>;
  saved?: string;
}

const hash = (s: string) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
};
const hex = (n: number, len: number) => n.toString(16).padStart(len, '0').slice(-len);

/** Split a command line like a shell: quotes group words, backslash escapes. */
export function shellWords(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q: '"' | "'" | '' = '';
  let has = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === q) q = '';
      else if (ch === '\\' && q === '"' && i + 1 < line.length) cur += line[++i];
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      q = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (cur || has) out.push(cur);
      cur = '';
      has = false;
    } else if (ch === '\\' && i + 1 < line.length) {
      cur += line[++i];
      has = true;
    } else {
      cur += ch;
      has = true;
    }
  }
  if (q) throw new Error('unclosed quote');
  if (cur || has) out.push(cur);
  return out;
}

// ---------- REST API controller ----------

export const deviceId = (d: Device) => {
  const h = hash(d.name).toString(16).padStart(8, '0');
  return `${h.slice(0, 8)}-${hex(hash(d.name + '1'), 4)}-4${hex(hash(d.name + '2'), 3)}-a${hex(hash(d.name + '3'), 3)}-${hex(hash(d.name + '4'), 6)}${hex(hash(d.name + '5'), 6)}`;
};
export const serialOf = (d: Device) => `FOC${(hash(d.name + 'sn') % 9000000) + 1000000}X${String.fromCharCode(65 + (hash(d.name) % 26))}`;
const mgmtIp = (d: Device) =>
  d.ifaces.find((f) => f.kind === 'svi' && f.ip)?.ip ?? d.ifaces.find((f) => f.kind === 'loop' && f.ip)?.ip ?? d.ifaces.find((f) => f.ip)?.ip ?? null;
const managed = (st: SimState) => Object.values(st.devices).filter((x) => x.kind !== 'host');

function reach(st: SimState, from: Device, ip: string | null, now: number) {
  if (!ip) return false;
  for (let i = 0; i < 2; i++) if (probe(st, from, ip, { now })?.type === 'echo-reply') return true;
  return false;
}

function deviceJson(st: SimState, ctrl: Device, d: Device, now: number) {
  const sw = d.kind === 'switch' || d.kind === 'l3switch';
  return {
    id: deviceId(d),
    hostname: d.hostname,
    managementIpAddress: mgmtIp(d),
    platformId: d.model,
    family: sw ? 'Switches and Hubs' : 'Routers',
    role: sw ? 'ACCESS' : 'BORDER ROUTER',
    softwareType: sw ? 'IOS' : 'IOS-XE',
    softwareVersion: sw ? '15.2(7)E' : '16.9.5',
    serialNumber: serialOf(d),
    reachabilityStatus: reach(st, ctrl, mgmtIp(d), now) ? 'Reachable' : 'Unreachable',
  };
}

const STATUS: Record<number, string> = { 200: 'OK', 201: 'Created', 400: 'Bad Request', 401: 'Unauthorized', 404: 'Not Found', 405: 'Method Not Allowed', 409: 'Conflict', 415: 'Unsupported Media Type', 503: 'Service Unavailable' };

interface Req {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  body?: string;
  user?: string;
}
type Res = [number, unknown];

/** Run one configuration line on a device as the controller would push it. */
type ExecCfg = (dev: string, lines: string[]) => string;

function apiRoute(st: SimState, ctrl: Device, api: ApiState, req: Req, now: number, exec: ExecCfg): Res {
  const p = req.path.replace(/\/+$/, '');
  if (p === '/api/v1/auth/token') {
    if (req.method !== 'POST') return [405, { error: 'Use POST to ask for a token' }];
    if (req.user !== `${api.user}:${api.pass}`) return [401, { error: 'Invalid credentials: send them with -u user:password (HTTP Basic auth)' }];
    const tok = `eyJ${hex(hash(`${now}${api.tokens.length}`), 8)}${hex(hash(String(now)), 8)}.${hex(hash(api.user + now), 8)}`;
    api.tokens.push(tok);
    return [200, { Token: tok }];
  }
  if (!p.startsWith('/api/v1/')) return [404, { error: `No such resource ${p || '/'}. The API lives under /api/v1/` }];
  const tok = req.headers['x-auth-token'];
  if (!tok || !api.tokens.includes(tok)) return [401, { error: 'Unauthorized: get a token from POST /api/v1/auth/token and send it in an X-Auth-Token header' }];
  const parts = p.split('/').slice(3); // after /api/v1
  if (parts[0] !== 'network-device') return [404, { error: `No such resource ${p}` }];
  if (parts.length === 1) {
    if (req.method !== 'GET') return [405, { error: 'This resource is read-only: use GET' }];
    let list = managed(st).map((d) => deviceJson(st, ctrl, d, now));
    const host = req.query.get('hostname');
    if (host) list = list.filter((d) => d.hostname === host);
    return [200, { response: list, count: list.length }];
  }
  const d = managed(st).find((x) => deviceId(x) === parts[1]);
  if (!d) return [404, { error: `No device with id ${parts[1]}` }];
  const sw = d.kind === 'switch' || d.kind === 'l3switch';
  if (parts.length === 2) return req.method === 'GET' ? [200, { response: deviceJson(st, ctrl, d, now) }] : [405, { error: 'Use GET' }];
  const needJson = (): Res | undefined => {
    if (!/application\/json/i.test(req.headers['content-type'] ?? '')) return [415, { error: 'Send JSON with the header Content-Type: application/json' }];
    return undefined;
  };
  const parse = (): [unknown, Res?] => {
    try {
      return [JSON.parse(req.body ?? '')];
    } catch (e: any) {
      return [undefined, [400, { error: `Invalid JSON: ${String(e.message).replace(/^JSON\.parse: /, '')}` }]];
    }
  };
  const pushable = (): Res | undefined => (reach(st, ctrl, mgmtIp(d), now) ? undefined : [503, { error: `Device ${d.hostname} is unreachable from the controller: check its management address and gateway` }]);
  if (parts[2] === 'vlan') {
    if (!sw) return [400, { error: `${d.hostname} is a router: VLANs live on switches` }];
    if (parts.length === 3 && req.method === 'GET') {
      return [200, { response: Object.entries(d.vlans).filter(([v]) => vlanExists(d, Number(v))).map(([v, name]) => ({ vlanId: Number(v), name })) }];
    }
    if (parts.length === 3 && req.method === 'POST') {
      const bad = needJson();
      if (bad) return bad;
      const [body, err] = parse();
      if (err) return err;
      const b = body as { vlanId?: unknown; name?: unknown };
      if (typeof b?.vlanId !== 'number' || !Number.isInteger(b.vlanId) || b.vlanId < 2 || b.vlanId > 1001) return [400, { error: 'vlanId must be a whole number from 2 to 1001 (a JSON number, not a string)' }];
      if (b.name !== undefined && (typeof b.name !== 'string' || !/^\S{1,32}$/.test(b.name))) return [400, { error: 'name must be a string of 1 to 32 characters without spaces' }];
      if (vlanExists(d, b.vlanId)) return [409, { error: `VLAN ${b.vlanId} already exists on ${d.hostname}` }];
      const down = pushable();
      if (down) return down;
      exec(d.name, [`vlan ${b.vlanId}`, ...(b.name ? [`name ${b.name}`] : [])]);
      return [201, { response: { vlanId: b.vlanId, name: st.devices[d.name].vlans[String(b.vlanId)] }, message: `VLAN ${b.vlanId} created on ${d.hostname}` }];
    }
    if (parts.length === 4 && req.method === 'DELETE') {
      const v = Number(parts[3]);
      if (!vlanExists(d, v)) return [404, { error: `No VLAN ${parts[3]} on ${d.hostname}` }];
      if (v === 1) return [400, { error: 'VLAN 1 cannot be deleted' }];
      const down = pushable();
      if (down) return down;
      exec(d.name, [`no vlan ${v}`]);
      return [200, { message: `VLAN ${v} deleted from ${d.hostname}` }];
    }
    return [405, { error: 'Use GET or POST on .../vlan, DELETE on .../vlan/{vlanId}' }];
  }
  if (parts[2] === 'interface' && parts.length === 3) {
    if (req.method === 'GET') {
      return [
        200,
        {
          response: d.ifaces
            .filter((f) => f.kind === 'phys' || f.kind === 'svi')
            .map((f) => ({ name: f.name, adminStatus: f.adminUp ? 'UP' : 'DOWN', description: f.description ?? '', ...(f.ip ? { ipv4Address: f.ip } : {}), ...(f.switchport && sw ? { vlanId: f.accessVlan, portMode: f.mode } : {}) })),
        },
      ];
    }
    if (req.method === 'PUT') {
      const bad = needJson();
      if (bad) return bad;
      const [body, err] = parse();
      if (err) return err;
      const b = body as { name?: unknown; description?: unknown; adminStatus?: unknown };
      const f = typeof b?.name === 'string' ? findIface(d, parseIfName(b.name) ?? '') : undefined;
      if (!f) return [400, { error: 'name must be an interface on the device, e.g. "GigabitEthernet0/1" or "Fa0/5"' }];
      if (b.adminStatus !== undefined && !/^(up|down)$/i.test(String(b.adminStatus))) return [400, { error: 'adminStatus must be "UP" or "DOWN"' }];
      if (b.description !== undefined && typeof b.description !== 'string') return [400, { error: 'description must be a string' }];
      const down = pushable();
      if (down) return down;
      const lines = [`interface ${f.name}`];
      if (typeof b.description === 'string') lines.push(b.description ? `description ${b.description}` : 'no description');
      if (b.adminStatus !== undefined) lines.push(/^down$/i.test(String(b.adminStatus)) ? 'shutdown' : 'no shutdown');
      exec(d.name, lines);
      return [200, { message: `${f.name} on ${d.hostname} updated` }];
    }
    return [405, { error: 'Use GET or PUT on .../interface' }];
  }
  return [404, { error: `No such resource ${p}` }];
}

/** Replace $NAME, ${NAME} and %NAME% with the PC's variables, except inside single quotes (as a shell does). */
export function expandVars(line: string, vars: Record<string, string> = {}): string {
  let out = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'") q = !q;
    if (!q) {
      const m = /^\$\{([A-Za-z_]\w*)\}|^\$([A-Za-z_]\w*)|^%([A-Za-z_]\w*)%/.exec(line.slice(i));
      if (m) {
        const name = (m[1] ?? m[2] ?? m[3]).toUpperCase();
        if (name in vars) {
          out += vars[name];
          i += m[0].length - 1;
          continue;
        }
      }
    }
    out += ch;
  }
  return out;
}

/** `set NAME=value`, `export NAME=value`, `NAME=value`, `set` (list) and `echo $NAME` on a PC. Undefined when the line is something else. */
export function varLine(pc: Device, line: string): string | undefined {
  const vars = ((pc.host ??= {}).vars ??= {});
  const t = line.trim();
  if (/^(set|env|printenv)$/i.test(t)) {
    const ks = Object.keys(vars).sort();
    return ks.length ? ks.map((k) => `${k}=${vars[k]}`).join('\n') + '\n' : 'No variables yet. Save one with: set NAME=value\n';
  }
  const m = /^(?:(?:set|export)\s+)?([A-Za-z_]\w*)=(.*)$/i.exec(t);
  if (m) {
    let v = m[2].trim();
    if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
    vars[m[1].toUpperCase()] = v;
    return '';
  }
  const e = /^echo\s+(.*)$/i.exec(t);
  if (e) return expandVars(e[1], vars).replace(/^(["'])(.*)\1$/, '$2') + '\n';
  return undefined;
}

/** curl from a PC: plain web fetches stay with the caller; requests to a controller API are answered here. */
export function curl(st: SimState, pc: Device, line: string, now: number, exec: ExecCfg): string | undefined {
  let w: string[];
  const vars = ((pc.host ??= {}).vars ??= {});
  const unset = /\$\{?([A-Za-z_]\w*)/.exec(line.replace(/'[^']*'/g, ''));
  if (unset && !(unset[1].toUpperCase() in vars)) return `curl: $${unset[1]} is not set on this PC. Save it first, for example: set ${unset[1].toUpperCase()}=<value>  (type set to list what is saved)\n`;
  line = expandVars(line, vars);
  try {
    w = shellWords(line).slice(1);
  } catch {
    return 'curl: unmatched quote in the command line: close every \' and "\n';
  }
  let method = '';
  let body: string | undefined;
  let user: string | undefined;
  let include = false;
  let url = '';
  const headers: Record<string, string> = {};
  for (let i = 0; i < w.length; i++) {
    const a = w[i];
    if (a === '-X' || a === '--request') method = (w[++i] ?? '').toUpperCase();
    else if (a === '-H' || a === '--header') {
      const h = w[++i] ?? '';
      const c = h.indexOf(':');
      if (c > 0) headers[h.slice(0, c).trim().toLowerCase()] = h.slice(c + 1).trim();
    } else if (a === '-d' || a === '--data' || a === '--data-raw') body = w[++i] ?? '';
    else if (a === '-u' || a === '--user') user = w[++i];
    else if (a === '-i' || a === '--include') include = true;
    else if (/^-[skvL]+$/.test(a) || a === '--insecure' || a === '--silent') continue;
    else if (a.startsWith('-')) return `curl: option ${a}: is unknown (this lab's curl knows -X -H -d -u -i -s -k)\n`;
    else url = a;
  }
  const m = /^(https?):\/\/([^/:?]+)(?::(\d+))?(\/[^?]*)?(?:\?(.*))?$/.exec(url);
  const api = m && Object.values(st.devices).find((x) => x.host?.api && x.host.ip === m[2]);
  // Not an API call: let the caller's plain web fetch handle it.
  if (!m || (!api && !method && body === undefined && !user && !Object.keys(headers).length && !m[4]?.startsWith('/api'))) return undefined;
  if (!isIp(m[2])) return `curl: (6) Could not resolve host: ${m[2]}\n`;
  const port = Number(m[3] ?? (m[1] === 'https' ? 443 : 80));
  const r = tcpConnect(st, pc, m[2], port, now);
  if (r !== 'open')
    return r === 'refused'
      ? `curl: (7) Failed to connect to ${m[2]} port ${port}: Connection refused${api && m[1] === 'http' ? ' (the controller answers on https only)' : ''}\n`
      : r === 'unreachable'
        ? `curl: (7) Failed to connect to ${m[2]} port ${port}: No route to host\n`
        : `curl: (28) Failed to connect to ${m[2]} port ${port}: Connection timed out\n`;
  if (!api) return `curl: (52) Empty reply from server\n`;
  const st0 = api.host!.api!;
  const req: Req = { method: method || (body !== undefined ? 'POST' : 'GET'), path: m[4] ?? '/', query: new URLSearchParams(m[5] ?? ''), headers, body, user };
  const [code, res] = apiRoute(st, api, st0, req, now, exec);
  let sent = '';
  try {
    if (body !== undefined) sent = '  ' + JSON.stringify(JSON.parse(body));
  } catch {
    sent = '  (invalid JSON)';
  }
  st0.log.push(`${new Date(now).toISOString().slice(11, 19)}  ${pc.name}  ${req.method} ${req.path}${m[5] ? '?' + m[5] : ''}  ${code}${sent}`);
  if (st0.log.length > 200) st0.log.shift();
  const text = JSON.stringify(res, null, 2);
  // Save what the next call needs, as a script would, so nothing has to be copied by hand.
  const saved: string[] = [];
  const rj = res as { Token?: string; response?: unknown };
  if (code === 200 && typeof rj.Token === 'string') {
    vars.TOKEN = rj.Token;
    saved.push('$TOKEN');
  }
  const list = Array.isArray(rj.response) ? rj.response : rj.response && typeof rj.response === 'object' && 'hostname' in rj.response ? [rj.response] : [];
  for (const x of list as { id?: string; hostname?: string }[]) {
    if (code !== 200 || !x?.id || !x.hostname) continue;
    const k = `${x.hostname.toUpperCase().replace(/\W/g, '_')}_ID`;
    vars[k] = x.id;
    saved.push('$' + k);
  }
  const note = saved.length
    ? `\n(Saved on this PC as ${saved.join(', ')}. Use ${saved[0] === '$TOKEN' ? '-H "X-Auth-Token: $TOKEN"' : `${saved[0]} in a URL, e.g. /api/v1/network-device/${saved[0]}/vlan`}. Type set to list them.)\n`
    : '';
  return (include ? `HTTP/1.1 ${code} ${STATUS[code] ?? ''}\nContent-Type: application/json\nContent-Length: ${text.length}\n\n` : '') + text + '\n' + note;
}

export function apiConsole(d: Device, line: string): string {
  const api = d.host!.api!;
  const cmd = line.trim().toLowerCase();
  if (cmd === 'apilog' || cmd === 'show log') return (api.log.length ? api.log.join('\n') : '(no API requests yet)') + '\n';
  if (cmd === 'help' || cmd === '?' || cmd === '')
    return [
      `${d.name}: network controller (REST API on https port 443, base path /api/v1)`,
      `  User ${api.user}, password ${api.pass}`,
      '',
      'Commands here:',
      '  apilog        requests the API answered: time, client, method, path, status',
      '',
      'Endpoints (send X-Auth-Token on all but the first):',
      '  POST   /api/v1/auth/token                         -u user:password, returns {"Token": ...}',
      '  GET    /api/v1/network-device[?hostname=SW1]      inventory',
      '  GET    /api/v1/network-device/{id}',
      '  GET    /api/v1/network-device/{id}/vlan',
      '  POST   /api/v1/network-device/{id}/vlan           {"vlanId": 30, "name": "VOICE"}',
      '  DELETE /api/v1/network-device/{id}/vlan/{vlanId}',
      '  GET    /api/v1/network-device/{id}/interface',
      '  PUT    /api/v1/network-device/{id}/interface      {"name": "Fa0/5", "description": "...", "adminStatus": "DOWN"}',
      '',
    ].join('\n');
  return `${line.trim().split(/\s+/)[0]}: this is the controller's console. Type help; call the API with curl from a PC.\n`;
}

// ---------- wireless LAN controller ----------

export const newWlc = (): WlcState => ({ ifaces: {}, wlans: {}, radius: {} });
const wlcPrompt = '(Cisco Controller) >';
export const WLC_PROMPT = wlcPrompt;
const dots = (label: string, value: string | number, width = 49) => `${label}${'.'.repeat(Math.max(2, width - label.length))} ${value}`;
const USAGE = "\nIncorrect usage. Use the '?' or <TAB> key to list commands.\n";

/** The access points whose controller address is this WLC, and whether each has joined (it can reach the WLC). */
export function apsOf(st: SimState, wlc: Device, now: number) {
  return Object.values(st.devices)
    .filter((x) => x.host?.ap && x.host.ap.wlc === wlc.host?.ip)
    .map((ap) => ({ ap, joined: !!ap.host?.ip && reach(st, ap, wlc.host!.ip!, now) }));
}

function wlcHelp() {
  return [
    'show sysinfo                       controller summary',
    'show interface summary             management and dynamic interfaces',
    'show wlan summary                  all WLANs',
    'show wlan <id>                     one WLAN in detail',
    'show ap summary                    access points that joined',
    'show radius summary                RADIUS servers',
    'config interface create <name> <vlan>',
    'config interface address dynamic-interface <name> <ip> <mask> <gateway>',
    'config interface delete <name>',
    'config wlan create <id> <profile> [<ssid>]',
    'config wlan delete <id>',
    'config wlan interface <id> <interface-name>',
    'config wlan enable|disable <id>',
    'config wlan broadcast-ssid enable|disable <id>',
    'config wlan security wpa enable|disable <id>',
    'config wlan security wpa wpa2|wpa3 enable|disable <id>',
    'config wlan security wpa akm psk|802.1x|sae enable|disable <id>',
    'config wlan security wpa akm psk set-key ascii <key> <id>',
    'config radius auth add <index> <ip> <port> ascii <secret>',
    'config radius auth delete <index>',
    'config wlan radius_server auth add <wlan-id> <server-index>',
    'save config',
    '',
  ].join('\n');
}

export function wlcLine(st: SimState, d: Device, line: string, now: number): string {
  const w = d.host!.wlc!;
  const t = line.trim().split(/\s+/).filter(Boolean);
  const lc = t.map((x) => x.toLowerCase());
  if (!t.length) return '';
  const is = (...words: string[]) => words.every((x, i) => lc[i] !== undefined && x.startsWith(lc[i]) && lc[i].length >= Math.min(2, x.length));
  if (lc[0] === 'help' || lc[0] === '?') return wlcHelp();
  const wlanOf = (id: string | undefined): Wlan | string => {
    if (!id || !/^\d+$/.test(id) || +id < 1 || +id > 512) return USAGE;
    return w.wlans[id] ?? `\nRequest failed: WLAN ${id} does not exist.\n`;
  };
  const mustBeOff = (id: string, x: Wlan) => (x.enabled ? `\nRequest failed: WLAN ${id} is enabled. Disable it first (config wlan disable ${id}), change it, then enable it again.\n` : '');

  if (is('show', 'sysinfo'))
    return [
      '',
      dots('Manufacturer\'s Name', 'Cisco Systems Inc.'),
      dots('Product Name', 'Cisco Controller'),
      dots('Product Version', '8.10.185.0'),
      dots('System Name', d.name),
      dots('IP Address', d.host?.ip ?? '0.0.0.0'),
      dots('Number of WLANs', Object.keys(w.wlans).length),
      dots('Number of Active Clients', 0),
      '(Labpane simulator: an AireOS-style teaching model, not Cisco software)',
      '',
    ].join('\n');
  if (is('show', 'interface', 'summary')) {
    const rows: [string, string, string, string, string, string][] = [['management', '1', String(w.ifaces.management?.vlan ?? 'untagged'), d.host?.ip ?? '0.0.0.0', 'Static', 'Yes']];
    for (const [n, f] of Object.entries(w.ifaces)) if (n !== 'management') rows.push([n, '1', String(f.vlan), f.ip ?? '0.0.0.0', 'Dynamic', 'No']);
    rows.push(['virtual', 'N/A', 'N/A', '192.0.2.1', 'Static', 'No']);
    return [
      '',
      dots(' Number of Interfaces', rows.length),
      '',
      'Interface Name                   Port Vlan Id  IP Address      Type    Ap Mgr Guest',
      '-------------------------------- ---- -------- --------------- ------- ------ -----',
      ...rows.map(([n, p, v, ip, ty, mgr]) => `${n.padEnd(33)}${p.padEnd(5)}${v.padEnd(9)}${ip.padEnd(16)}${ty.padEnd(8)}${mgr.padEnd(7)}No`),
      '',
    ].join('\n');
  }
  if (is('show', 'wlan', 'summary')) {
    const ids = Object.keys(w.wlans).sort((a, b) => +a - +b);
    return [
      '',
      dots('Number of WLANs', ids.length),
      '',
      'WLAN ID  WLAN Profile Name / SSID               Status    Interface Name        PMIPv6 Mobility',
      '-------  -------------------------------------  --------  --------------------  ---------------',
      ...ids.map((id) => {
        const x = w.wlans[id];
        return `${id.padEnd(9)}${`${x.profile} / ${x.ssid}`.padEnd(39)}${(x.enabled ? 'Enabled' : 'Disabled').padEnd(10)}${x.iface.padEnd(22)}none`;
      }),
      '',
    ].join('\n');
  }
  if (is('show', 'wlan') && t[2] && /^\d+$/.test(t[2])) {
    const x = wlanOf(t[2]);
    if (typeof x === 'string') return x;
    const en = (b: boolean) => (b ? 'Enabled' : 'Disabled');
    return [
      '',
      dots('WLAN Identifier', t[2]),
      dots('Profile Name', x.profile),
      dots('Network Name (SSID)', x.ssid),
      dots('Status', en(x.enabled)),
      dots('Broadcast SSID', en(x.broadcast)),
      dots('Interface', x.iface),
      'Security',
      dots('   802.11 Authentication:', 'Open System'),
      dots('   Wi-Fi Protected Access (WPA/WPA2/WPA3)', en(x.wpa)),
      dots('      WPA (SSN IE)', 'Disabled'),
      dots('      WPA2 (RSN IE)', en(x.wpa && x.wpa2)),
      dots('      WPA3 (WPA3 IE)', en(x.wpa && x.wpa3)),
      '      Auth Key Management',
      dots('         802.1x', en(x.dot1x)),
      dots('         PSK', en(x.psk)),
      dots('         SAE', en(x.sae)),
      dots('      PSK key', x.pskKey ? 'set (hidden)' : 'not set'),
      '   Radius Servers',
      ...(x.radius.length ? x.radius.map((i) => dots('      Authentication', `${i} ${w.radius[i]?.ip ?? '?'} ${w.radius[i]?.port ?? ''}`)) : [dots('      Authentication', 'Global Servers')]),
      '',
    ].join('\n');
  }
  if (is('show', 'ap', 'summary')) {
    const aps = apsOf(st, d, now).filter((a) => a.joined);
    return [
      '',
      dots('Number of APs', aps.length),
      '',
      'AP Name             Slots  AP Model              Ethernet MAC       Location          Country  IP Address       Clients',
      '------------------  -----  --------------------  -----------------  ----------------  -------  ---------------  -------',
      ...aps.map(({ ap }) => `${ap.name.padEnd(20)}2      ${'AIR-AP2802I-E-K9'.padEnd(22)}${ap.ifaces[0].mac.replace(/\./g, '').replace(/(..)(?=.)/g, '$1:').padEnd(19)}${'default location'.padEnd(18)}RO       ${(ap.host?.ip ?? '').padEnd(17)}0`),
      '',
    ].join('\n');
  }
  if (is('show', 'radius', 'summary')) {
    const ids = Object.keys(w.radius).sort((a, b) => +a - +b);
    return ['', 'Authentication Servers', '', 'Idx  Type  Server Address    Port    State     Tout  MgmtTout RFC3576', '---  ----  ----------------  ------  --------  ----  -------- -------', ...ids.map((i) => `${i.padEnd(5)}NM    ${w.radius[i].ip.padEnd(18)}${String(w.radius[i].port).padEnd(8)}Enabled   2     5        Disabled`), ''].join('\n');
  }
  if (is('save', 'config')) {
    w.saved = JSON.stringify({ ...w, saved: undefined });
    return '\nConfiguration Saved!\n';
  }
  if (lc[0] && 'config'.startsWith(lc[0]) && lc[0].length >= 4) {
    const a = lc.slice(1);
    const at = (i: number) => a[i] ?? '';
    const kw = (i: number, word: string) => at(i).length >= 2 && word.startsWith(at(i));
    const raw = t.slice(1);
    // config interface ...
    if (kw(0, 'interface')) {
      if (kw(1, 'create') && raw[2] && /^\d+$/.test(raw[3] ?? '')) {
        const name = raw[2];
        if (name === 'management' || w.ifaces[name]) return `\nRequest failed: interface ${name} already exists.\n`;
        const vlan = Number(raw[3]);
        if (vlan < 1 || vlan > 4094) return USAGE;
        if (Object.values(w.ifaces).some((f) => f.vlan === vlan)) return `\nRequest failed: VLAN ${vlan} is already used by another interface.\n`;
        w.ifaces[name] = { vlan };
        return '';
      }
      if (kw(1, 'address') && kw(2, 'dynamic-interface') && raw[3] && [raw[4], raw[5], raw[6]].every((x) => x && isIp(x))) {
        const f = w.ifaces[raw[3]];
        if (!f || raw[3] === 'management') return `\nRequest failed: dynamic interface ${raw[3]} does not exist. Create it first.\n`;
        Object.assign(f, { ip: raw[4], mask: raw[5], gw: raw[6] });
        return '';
      }
      if (kw(1, 'delete') && raw[2]) {
        if (!w.ifaces[raw[2]] || raw[2] === 'management') return `\nRequest failed: interface ${raw[2]} does not exist.\n`;
        const user = Object.entries(w.wlans).find(([, x]) => x.iface === raw[2]);
        if (user) return `\nRequest failed: WLAN ${user[0]} uses interface ${raw[2]}. Map the WLAN to another interface first.\n`;
        delete w.ifaces[raw[2]];
        return '';
      }
      return USAGE;
    }
    if (kw(0, 'radius') && kw(1, 'auth')) {
      if (kw(2, 'add') && /^\d+$/.test(raw[3] ?? '') && isIp(raw[4] ?? '') && /^\d+$/.test(raw[5] ?? '') && kw(6, 'ascii') && raw[7]) {
        if (w.radius[raw[3]]) return `\nRequest failed: server index ${raw[3]} is in use.\n`;
        w.radius[raw[3]] = { ip: raw[4], port: Number(raw[5]), secret: raw[7] };
        return '';
      }
      if (kw(2, 'delete') && raw[3]) {
        if (!w.radius[raw[3]]) return `\nRequest failed: no server ${raw[3]}.\n`;
        delete w.radius[raw[3]];
        return '';
      }
      return USAGE;
    }
    if (kw(0, 'wlan')) {
      if (kw(1, 'create') && /^\d+$/.test(raw[2] ?? '') && raw[3]) {
        const id = raw[2];
        if (+id < 1 || +id > 512) return USAGE;
        if (w.wlans[id]) return `\nRequest failed: WLAN ${id} already exists.\n`;
        const ssid = raw[4] ?? raw[3];
        if (Object.values(w.wlans).some((x) => x.profile === raw[3])) return `\nRequest failed: profile name ${raw[3]} is already used.\n`;
        // A new WLAN starts disabled, on the management interface, with WPA2 and 802.1X: like the real default.
        w.wlans[id] = { profile: raw[3], ssid, iface: 'management', enabled: false, broadcast: true, wpa: true, wpa2: true, wpa3: false, psk: false, dot1x: true, sae: false, radius: [] };
        return '';
      }
      if (kw(1, 'delete') && raw[2]) {
        const x = wlanOf(raw[2]);
        if (typeof x === 'string') return x;
        delete w.wlans[raw[2]];
        return '';
      }
      if ((kw(1, 'enable') || kw(1, 'disable')) && raw[2]) {
        const x = wlanOf(raw[2]);
        if (typeof x === 'string') return x;
        if (kw(1, 'enable')) {
          if (x.wpa && x.psk && !x.pskKey) return `\nRequest failed: WLAN ${raw[2]} uses PSK but no key is set (config wlan security wpa akm psk set-key ascii <key> ${raw[2]}).\n`;
          if (x.wpa && !x.psk && !x.dot1x && !x.sae) return `\nRequest failed: WLAN ${raw[2]} has WPA on but no key management (PSK, 802.1X or SAE).\n`;
          if (x.wpa && x.wpa3 && x.psk && !x.sae) return `\nRequest failed: WPA3 personal uses SAE, not PSK: enable akm sae for WLAN ${raw[2]}.\n`;
          if (x.wpa && !x.wpa2 && !x.wpa3) return `\nRequest failed: turn on WPA2 or WPA3 for WLAN ${raw[2]}.\n`;
        }
        x.enabled = kw(1, 'enable');
        return '';
      }
      if (kw(1, 'interface') && raw[2] && raw[3]) {
        const x = wlanOf(raw[2]);
        if (typeof x === 'string') return x;
        if (raw[3] !== 'management' && !w.ifaces[raw[3]]) return `\nRequest failed: interface ${raw[3]} does not exist.\n`;
        const off = mustBeOff(raw[2], x);
        if (off) return off;
        x.iface = raw[3];
        return '';
      }
      if (kw(1, 'broadcast-ssid') && (kw(2, 'enable') || kw(2, 'disable')) && raw[3]) {
        const x = wlanOf(raw[3]);
        if (typeof x === 'string') return x;
        x.broadcast = kw(2, 'enable');
        return '';
      }
      if (kw(1, 'radius_server') && kw(2, 'auth') && kw(3, 'add') && raw[4] && raw[5]) {
        const x = wlanOf(raw[4]);
        if (typeof x === 'string') return x;
        if (!w.radius[raw[5]]) return `\nRequest failed: RADIUS server ${raw[5]} is not configured (config radius auth add ...).\n`;
        if (!x.radius.includes(Number(raw[5]))) x.radius.push(Number(raw[5]));
        return '';
      }
      if (kw(1, 'security') && kw(2, 'wpa')) {
        // config wlan security wpa enable|disable <id>
        if ((kw(3, 'enable') || kw(3, 'disable')) && raw[4]) {
          const x = wlanOf(raw[4]);
          if (typeof x === 'string') return x;
          const off = mustBeOff(raw[4], x);
          if (off) return off;
          x.wpa = kw(3, 'enable');
          return '';
        }
        // config wlan security wpa wpa2|wpa3 enable|disable <id>
        if ((at(3) === 'wpa2' || at(3) === 'wpa3') && (kw(4, 'enable') || kw(4, 'disable')) && raw[5]) {
          const x = wlanOf(raw[5]);
          if (typeof x === 'string') return x;
          const off = mustBeOff(raw[5], x);
          if (off) return off;
          x[at(3) as 'wpa2' | 'wpa3'] = kw(4, 'enable');
          return '';
        }
        if (kw(3, 'akm')) {
          const which = at(4) === '802.1x' ? 'dot1x' : at(4) === 'psk' ? 'psk' : at(4) === 'sae' ? 'sae' : '';
          if (which === 'psk' && kw(5, 'set-key') && kw(6, 'ascii') && raw[7] && raw[8]) {
            const x = wlanOf(raw[8]);
            if (typeof x === 'string') return x;
            const off = mustBeOff(raw[8], x);
            if (off) return off;
            if (raw[7].length < 8 || raw[7].length > 63) return '\nRequest failed: a PSK key is 8 to 63 ASCII characters.\n';
            x.pskKey = raw[7];
            return '';
          }
          if (which && (kw(5, 'enable') || kw(5, 'disable')) && raw[6]) {
            const x = wlanOf(raw[6]);
            if (typeof x === 'string') return x;
            const off = mustBeOff(raw[6], x);
            if (off) return off;
            x[which] = kw(5, 'enable');
            return '';
          }
        }
      }
      return USAGE;
    }
    return USAGE;
  }
  if (lc[0] === 'ping' && t[1]) {
    if (!isIp(t[1])) return USAGE;
    const ok = reach(st, d, t[1], now);
    return `\nSend count=3, Receive count=${ok ? 3 : 0} from ${t[1]}\n`;
  }
  return USAGE;
}

export function apConsole(st: SimState, d: Device, line: string, now: number): string | undefined {
  const t = line.trim().toLowerCase();
  if (t === 'show capwap client rcb' || t === 'show capwap ip config' || t === 'show capwap') {
    const ap = d.host!.ap!;
    const wlc = Object.values(st.devices).find((x) => x.host?.wlc && x.host.ip === ap.wlc);
    const joined = !!wlc && !!d.host?.ip && reach(st, d, ap.wlc, now);
    return [
      `AP name            : ${d.name}`,
      `AP IP address      : ${d.host?.ip ?? 'none'} (${d.host?.dhcp ? 'DHCP' : 'static'})`,
      `Controller address : ${ap.wlc}`,
      `CAPWAP state       : ${joined ? 'RUN (joined the controller)' : 'DISCOVERY (no answer from the controller)'}`,
      '',
    ].join('\n');
  }
  return undefined;
}


/** An HTTP request from a host, for Python's requests in the automation lab: same controller, same log as curl. */
export function httpRequest(
  st: SimState,
  pc: Device,
  r: { method: string; url: string; headers?: Record<string, string>; body?: string; user?: string },
  now: number,
  exec: ExecCfg,
): { status: number; body: string; error?: string } {
  const m = /^(https?):\/\/([^/:?]+)(?::(\d+))?(\/[^?]*)?(?:\?(.*))?$/.exec(r.url);
  if (!m) return { status: 0, body: '', error: `requests.exceptions.InvalidURL: Invalid URL '${r.url}': No scheme supplied. Perhaps you meant https://${r.url}?` };
  if (!isIp(m[2])) return { status: 0, body: '', error: `requests.exceptions.ConnectionError: Failed to resolve '${m[2]}' (use the IP address in this lab)` };
  const api = Object.values(st.devices).find((x) => x.host?.api && x.host.ip === m[2]);
  const port = Number(m[3] ?? (m[1] === 'https' ? 443 : 80));
  const c = tcpConnect(st, pc, m[2], port, now);
  if (c !== 'open')
    return {
      status: 0,
      body: '',
      error:
        c === 'refused'
          ? `requests.exceptions.ConnectionError: HTTPConnectionPool(host='${m[2]}', port=${port}): [Errno 111] Connection refused${api && m[1] === 'http' ? ' (the controller answers on https only)' : ''}`
          : `requests.exceptions.ConnectTimeout: HTTPSConnectionPool(host='${m[2]}', port=${port}): Max retries exceeded (connect timeout)`,
    };
  if (!api) return { status: 0, body: '', error: `requests.exceptions.ConnectionError: ('Connection aborted.', RemoteDisconnected('Remote end closed connection without response'))` };
  const headers = Object.fromEntries(Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const req: Req = { method: (r.method || 'GET').toUpperCase(), path: m[4] ?? '/', query: new URLSearchParams(m[5] ?? ''), headers, body: r.body, user: r.user };
  const st0 = api.host!.api!;
  const [code, res] = apiRoute(st, api, st0, req, now, exec);
  let sent = '';
  try {
    if (r.body !== undefined) sent = '  ' + JSON.stringify(JSON.parse(r.body));
  } catch {
    sent = '  (invalid JSON)';
  }
  st0.log.push(`${new Date(now).toISOString().slice(11, 19)}  ${pc.name}  ${req.method} ${req.path}${m[5] ? '?' + m[5] : ''}  ${code}${sent}`);
  if (st0.log.length > 200) st0.log.shift();
  return { status: code, body: JSON.stringify(res) };
}
