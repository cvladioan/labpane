// Labpane's own network simulator: the device model.
// Plain JSON-serialisable state, so a lab can be saved and restored as one object.

export type DeviceKind = 'switch' | 'l3switch' | 'router' | 'host';
export type SwMode = 'access' | 'trunk' | 'dynamic auto' | 'dynamic desirable';

export interface Iface {
  name: string; // full IOS name: FastEthernet0/1, GigabitEthernet0/0.10, Vlan10, Loopback0, eth0
  kind: 'phys' | 'svi' | 'subif' | 'loop' | 'nic' | 'po' | 'tunnel';
  tunSrc?: string; // GRE tunnel: source interface name or address
  tunDst?: string; // GRE tunnel: destination address
  adminUp: boolean;
  description?: string;
  mac: string;
  // Layer 2 (switch ports while `switchport` is on)
  switchport: boolean;
  mode: SwMode;
  nonegotiate: boolean;
  accessVlan: number;
  nativeVlan: number;
  allowed: string; // VLAN list spec, e.g. "1-4094" or "10,20,99"
  trunkEncap?: 'dot1q' | 'negotiate'; // l3switch only (they also support ISL)
  // Layer 3
  ip?: string;
  mask?: string;
  dot1q?: { vlan: number; native: boolean }; // router subinterfaces
  speed?: string;
  duplex?: string;
  errDisabled?: string; // reason, e.g. 'bpduguard'; cleared by shutdown / no shutdown
  channel?: { group: number; mode: ChannelMode };
  stp?: { cost?: number; prio?: number; portfast?: 'edge' | 'trunk' | 'disable'; bpduguard?: boolean; rootGuard?: boolean; vlanCost?: Record<string, number>; vlanPrio?: Record<string, number> };
  cdp?: boolean; // undefined = enabled
  lldpTx?: boolean; // undefined = enabled
  lldpRx?: boolean;
  errAt?: number; // when it was err-disabled (for errdisable recovery)
  aclIn?: string;
  aclOut?: string;
  helper?: string[]; // ip helper-address (DHCP relay)
  relayTrusted?: boolean; // ip dhcp relay information trusted
  psec?: PortSecurity;
  snoopTrust?: boolean;
  snoopRate?: number;
  daiTrust?: boolean;
  natSide?: 'inside' | 'outside';
  hsrp?: Record<string, HsrpGroup>; // by group number
  hsrpVer?: 2;
  v6?: V6If;
  bandwidth?: number; // kbps (bandwidth command)
  ospf?: OspfIf;
  ospf6?: OspfIf; // OSPFv3 (ipv6 ospf ...)
  voiceVlan?: number; // switchport voice vlan
  vrrp?: Record<string, VrrpGroup>; // by group number
  raGuard?: string; // ipv6 nd raguard attach-policy <name> ('' = the default policy)
  extra?: string[]; // accepted interface lines we do not model, kept in running-config
}

export interface OspfIf {
  pid?: number; // ip ospf <pid> area <a>
  area?: string;
  cost?: number;
  prio?: number;
  hello?: number;
  dead?: number;
  net?: 'point-to-point' | 'broadcast';
  // election state (router IDs), kept across commands: the DR is not pre-empted
  dr?: string;
  bdr?: string;
  since?: number; // when OSPF came up on this interface (40 s wait timer before electing alone)
}
export interface OspfNbr { rid: string; ip: string; iface: string; peerIf?: string; prio: number; state: 'FULL' | '2WAY' | 'INIT'; role: 'DR' | 'BDR' | 'DROTHER' | '-'; at: number }
export interface OspfRoute { net: string; // IPv4 dotted, or IPv6 as IOS prints it
  len: number; cost: number; kind: 'O' | 'IA' | 'E2'; adv: string; nhs: { ip: string; iface: string; from: string }[] }
export interface OspfConfig {
  pid: number;
  extra?: string[]; // accepted lines we do not model (log-adjacency-changes, distance), kept in running-config
  rid?: string; // router-id command
  ridActive?: string; // router ID in use (changes only with clear ip ospf process)
  networks: { ip: string; wc: string; area: string }[];
  passive: string[];
  passiveDefault?: boolean;
  activeIfs?: string[]; // no passive-interface X (with passive-interface default)
  defaultOrig?: 'on' | 'always';
  refBw?: number; // Mbps
  maxPaths?: number;
  // computed by ospfUpdate
  warned?: string[]; // warnings currently logged (duplicate router ID, area mismatch), so each is logged once
  nbrs?: OspfNbr[];
  routes?: OspfRoute[];
}
/** IPv6 on an interface. Addresses are stored as IOS prints them (FE80::1, 2001:DB8::1). */
export interface V6If {
  addrs: { a: string; len: number; eui?: boolean }[]; // configured global/unique-local addresses (eui: typed with eui-64)
  ll?: string; // manual link-local (ipv6 address X link-local)
  enable?: boolean; // ipv6 enable
  auto?: boolean; // ipv6 address autoconfig
  autoDefault?: boolean; // ipv6 address autoconfig default
  learned?: { a: string; len: number; gw: string }; // what SLAAC gave it
}
export interface StaticRoute6 { net: string; len: number; nh?: string; iface?: string; ad: number }
export interface NdEntry { ip: string; mac: string; iface: string; at: number }

export interface HsrpGroup {
  ip?: string; // virtual IP
  prio?: number;
  preempt?: boolean;
  track?: { iface: string; dec: number }[];
  state?: 'Init' | 'Listen' | 'Standby' | 'Active';
  changes?: number;
  at?: number;
}

export interface VrrpGroup {
  ip?: string; // virtual IP
  prio?: number;
  preempt?: boolean; // undefined = on (VRRP preempts by default)
  desc?: string;
  state?: 'Init' | 'Backup' | 'Master';
  changes?: number;
  at?: number;
}

/** AAA servers and server groups (tacacs server NAME, radius server NAME, aaa group server). */
export interface AaaConfig {
  tacacs: Record<string, { ip?: string; key?: string; port?: number }>;
  radius: Record<string, { ip?: string; key?: string; auth?: number; acct?: number }>;
  groups: Record<string, { proto: 'tacacs+' | 'radius'; servers: string[] }>;
}
/** A SPAN session (monitor session N). */
export interface SpanSession { src: { iface: string; dir: 'both' | 'rx' | 'tx' }[]; vlans: { vlan: number; dir: 'both' | 'rx' | 'tx' }[]; dst?: string }

export interface NatEntry {
  proto: 'icmp' | 'tcp' | 'udp' | 'any';
  il: string; // inside local
  ilp?: number;
  ig: string; // inside global
  igp?: number;
  ol?: string; // outside (local = global: no outside NAT)
  olp?: number;
  static?: boolean;
  at: number;
}
export interface NatConfig {
  statics: { local: string; global: string; proto?: 'tcp' | 'udp'; lport?: number; gport?: number }[];
  rules: { acl: string; pool?: string; iface?: string; overload: boolean }[];
  pools: Record<string, { start: string; end: string; mask: string }>;
  trans: NatEntry[];
  hits: number;
  misses: number;
}

export interface PortSecurity {
  on: boolean;
  max: number;
  violation: 'shutdown' | 'restrict' | 'protect';
  sticky: boolean;
  macs: { mac: string; vlan: number; type: 'static' | 'sticky' | 'dynamic' }[];
  count: number; // violations
  last?: string; // last source mac:vlan
  aging?: number;
}

export interface AddrSpec { ip: string; wc: string } // any = 0.0.0.0 255.255.255.255
export interface PortSpec { op: 'eq' | 'neq' | 'gt' | 'lt' | 'range'; ports: number[] }
export interface AclEntry {
  seq: number;
  action: 'permit' | 'deny' | 'remark';
  text?: string; // remark text
  proto?: 'ip' | 'icmp' | 'tcp' | 'udp' | 'gre' | 'ospf';
  src?: AddrSpec;
  sport?: PortSpec;
  dst?: AddrSpec;
  dport?: PortSpec;
  icmpType?: string;
  established?: boolean;
  log?: boolean;
  matches: number;
}
export interface Acl { kind: 'standard' | 'extended'; named: boolean; entries: AclEntry[] }
export interface DhcpPool { network?: string; mask?: string; gw?: string[]; dns?: string[]; domain?: string; lease?: string }
export interface DhcpBinding { ip: string; mac: string; pool: string; at: number }
export interface SnoopBinding { mac: string; ip: string; vlan: number; port: string; at: number }

export type ChannelMode = 'on' | 'active' | 'passive' | 'desirable' | 'auto';

export interface StaticRoute {
  net: string;
  mask: string;
  nh?: string; // next-hop IP
  iface?: string; // exit interface (full name)
  ad: number;
}

export interface MacEntry {
  vlan: number;
  mac: string;
  port: string;
  at: number; // ms timestamp, for 300 s aging
}

export interface ArpEntry {
  ip: string;
  mac: string;
  iface: string; // L3 interface it was learned on
  at: number;
}

export interface Device {
  name: string;
  kind: DeviceKind;
  model: string; // shown in show version / CDP
  hostname: string;
  ifaces: Iface[];
  vlans: Record<string, string>; // id -> name (switches)
  ipRouting: boolean;
  defaultGateway?: string; // layer 2 switches
  routes: StaticRoute[];
  v6Routing?: boolean; // ipv6 unicast-routing
  routes6?: StaticRoute6[];
  nd?: NdEntry[]; // IPv6 neighbour cache
  ospf?: OspfConfig;
  ospf6?: OspfConfig; // ipv6 router ospf (networks unused)
  enableSecret?: string;
  domainLookup: boolean;
  extra: string[]; // accepted global lines we do not model, kept in running-config
  lines: { con: string[]; vty: string[] };
  host?: {
    ip?: string; mask?: string; gw?: string; dns?: string; dhcp?: boolean; services?: number[]; records?: Record<string, string>; syslog?: string[]; ip6?: string; len6?: number; gw6?: string; auto6?: boolean; slaac6?: boolean;
    api?: import('./apps.js').ApiState; // a network controller with a REST API
    vars?: Record<string, string>; // shell variables on a PC ($TOKEN, $SW1_ID), filled by `set` and by API replies
    wlc?: import('./apps.js').WlcState; // a wireless LAN controller (its console is the WLC CLI)
    ap?: { wlc: string }; // an access point and the controller address it joins
    dev?: import('./ansible.js').DevState; // an automation host: files, Ansible, Python (run in the browser)
    files?: Record<string, string>; // files on this PC (or on a file server: what TFTP/SCP/SFTP serve and store)
    users?: Record<string, string>; // SCP/SFTP accounts on a file server: user -> password
    aaa?: { proto: 'tacacs+' | 'radius'; key: string; users: Record<string, string>; log?: string[] }; // an AAA server (ISE/ACS-like)
    capture?: string[]; // frames this PC's NIC saw (Wireshark-style summary lines)
    capN?: number; // frame counter for the capture
    rogueRa?: string; // lab tool: this PC answers router solicitations with this /64 prefix, like a rogue router
    storm?: boolean; // lab tool: this PC's NIC is sending a broadcast storm
  };
  arp: ArpEntry[];
  mac: MacEntry[];
  startup?: string; // saved running-config text
  saved?: string; // the device as saved (JSON), what reload brings back
  log: string[]; // console log buffer (newest last)
  stp?: { mode?: 'pvst' | 'rapid-pvst'; prio?: Record<string, number>; off?: number[]; portfastDefault?: boolean; bpduguardDefault?: boolean };
  cdp?: boolean; // undefined = cdp run (on)
  lldp?: boolean; // lldp run (off by default)
  lb?: string; // port-channel load-balance method
  seen?: string[]; // warnings already logged (e.g. CDP native VLAN mismatch), so they are logged once
  acls?: Record<string, Acl>;
  dhcp?: { pools: Record<string, DhcpPool>; excluded: [string, string][]; bindings: DhcpBinding[]; off?: boolean; trustAll?: boolean };
  snoop?: { on: boolean; vlans: number[]; noOpt82?: boolean; bindings: SnoopBinding[] };
  dai?: { vlans: number[]; drops: Record<string, number>; fwd?: Record<string, number> };
  errRecovery?: { causes: string[]; interval?: number };
  nat?: NatConfig;
  ntp?: { servers: string[]; master?: number; tz?: [string, number, number] };
  logging?: { hosts: string[]; trap?: number; buffered?: number; console?: number };
  snmp?: { communities: Record<string, { mode: 'ro' | 'rw'; acl?: string }>; location?: string; contact?: string; hosts: { ip: string; community: string; ver: string }[] };
  ssh?: { on?: boolean; modulus?: number; ver?: 2; timeout?: number; retries?: number };
  flash?: Record<string, string>; // files in flash: (besides the IOS image), e.g. a backup copy of the configuration
  aaa?: AaaConfig;
  span?: Record<string, SpanSession>;
  raPolicies?: Record<string, { role: 'host' | 'router' }>; // ipv6 nd raguard policy
}

export interface Link {
  a: [string, string]; // [device, full iface name]
  b: [string, string];
}

export interface SimState {
  devices: Record<string, Device>;
  links: Link[];
}

// ---------- interface names ----------

const IF_TYPES: { full: string; short: string }[] = [
  { full: 'FastEthernet', short: 'Fa' },
  { full: 'GigabitEthernet', short: 'Gi' },
  { full: 'Vlan', short: 'Vl' },
  { full: 'Loopback', short: 'Lo' },
  { full: 'Port-channel', short: 'Po' },
  { full: 'Tunnel', short: 'Tu' },
  { full: 'Ethernet', short: 'Et' },
];

export const shortIf = (full: string) => {
  for (const t of IF_TYPES) if (full.startsWith(t.full)) return t.short + full.slice(t.full.length);
  return full;
};

/** Parse what the learner typed ("fa0/1", "g0/0.10", "vlan 10", "Lo0") into a full name, or undefined. */
export function parseIfName(typed: string): string | undefined {
  const m = /^([a-z-]+)\s*([0-9][0-9/.]*)$/i.exec(typed.trim());
  if (!m) return undefined;
  const word = m[1].toLowerCase();
  const num = m[2];
  const hits = IF_TYPES.filter((t) => t.full.toLowerCase().startsWith(word));
  // "e" alone is ambiguous on IOS; prefer exact-prefix order like IOS (fa, gi, vl, lo, po, et)
  const t = hits.length === 1 ? hits[0] : hits.find((h) => h.short.toLowerCase() === word.slice(0, 2) && word.length >= 2);
  if (!t) return undefined;
  if (t.full === 'Vlan' || t.full === 'Loopback' || t.full === 'Port-channel' || t.full === 'Tunnel') {
    if (!/^\d+$/.test(num)) return undefined;
  } else if (!/^\d+(\/\d+){1,2}(\.\d+)?$/.test(num)) return undefined;
  return t.full + num;
}

// ---------- VLAN lists ----------

export function parseVlanList(spec: string): number[] | undefined {
  const out = new Set<number>();
  for (const part of spec.split(',')) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
    if (!m) return undefined;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b > 4094 || b < a) return undefined;
    for (let v = a; v <= b; v++) out.add(v);
  }
  return [...out].sort((x, y) => x - y);
}

export function formatVlanList(vs: Iterable<number>): string {
  const a = [...new Set(vs)].sort((x, y) => x - y);
  if (!a.length) return 'none';
  const parts: string[] = [];
  for (let i = 0; i < a.length; ) {
    let j = i;
    while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++;
    parts.push(j > i ? `${a[i]}-${a[j]}` : String(a[i]));
    i = j + 1;
  }
  return parts.join(',');
}

const allowedCache = new Map<string, Set<number>>();
export function allowedSet(spec: string): Set<number> {
  let s = allowedCache.get(spec);
  if (!s) {
    s = new Set(spec === 'none' ? [] : parseVlanList(spec) ?? []);
    allowedCache.set(spec, s);
  }
  return s;
}

// ---------- IPv4 helpers ----------

export const ipToInt = (ip: string) => ip.split('.').reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
export const intToIp = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
export const isIp = (s: string) => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(s) && s.split('.').every((o) => Number(o) <= 255);
export const maskToLen = (mask: string) => {
  const n = ipToInt(mask);
  let len = 0;
  while (len < 32 && n & (0x80000000 >>> len)) len++;
  return len;
};
export const lenToMask = (len: number) => intToIp(len === 0 ? 0 : (0xffffffff << (32 - len)) >>> 0);
export const isMask = (s: string) => {
  if (!isIp(s)) return false;
  const n = ipToInt(s);
  const len = maskToLen(s);
  return n === ipToInt(lenToMask(len));
};
export const network = (ip: string, mask: string) => intToIp((ipToInt(ip) & ipToInt(mask)) >>> 0);
export const sameNet = (a: string, b: string, mask: string) => network(a, mask) === network(b, mask);
export const broadcastOf = (ip: string, mask: string) => intToIp((ipToInt(network(ip, mask)) | (~ipToInt(mask) >>> 0)) >>> 0);

// ---------- MAC addresses ----------

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h >>> 0;
}
/** A stable, Cisco-looking MAC for device+index. */
export function makeMac(seed: string, index: number, oui = '0c1a'): string {
  const h = hash(seed);
  const b = (h ^ index * 0x9e3779b1) >>> 0;
  const hex = (n: number, w: number) => n.toString(16).padStart(w, '0').slice(-w);
  return `${oui}.${hex(h >>> 16, 2)}${hex(h, 2)}.${hex(b >>> 8, 2)}${hex(index, 2)}`;
}

// ---------- factories ----------

export function newIface(name: string, kind: Iface['kind'], mac: string, isSwitchPort: boolean): Iface {
  return {
    name,
    kind,
    adminUp: kind !== 'svi',
    mac,
    switchport: isSwitchPort,
    mode: 'dynamic auto',
    nonegotiate: false,
    accessVlan: 1,
    nativeVlan: 1,
    allowed: '1-4094',
  };
}

const DEFAULT_VLANS: Record<string, string> = {
  '1': 'default',
  '1002': 'fddi-default',
  '1003': 'token-ring-default',
  '1004': 'fddinet-default',
  '1005': 'trnet-default',
};

export function newDevice(name: string, kind: DeviceKind, opts: { model?: string; ports?: string[] } = {}): Device {
  const base = makeMac(name, 0);
  const d: Device = {
    name,
    kind,
    model: opts.model ?? (kind === 'switch' ? 'WS-C2960-24TT-L' : kind === 'l3switch' ? 'WS-C3560-24PS' : kind === 'router' ? 'ISR4321' : 'PC'),
    hostname: kind === 'host' ? name : kind === 'router' ? 'Router' : 'Switch',
    ifaces: [],
    vlans: kind === 'switch' || kind === 'l3switch' ? { ...DEFAULT_VLANS } : {},
    ipRouting: kind === 'router',
    routes: [],
    domainLookup: true,
    extra: [],
    lines: { con: [], vty: [] },
    arp: [],
    mac: [],
    log: [],
  };
  let i = 1;
  if (kind === 'switch' || kind === 'l3switch') {
    const ports = opts.ports ?? [...Array.from({ length: 24 }, (_, k) => `FastEthernet0/${k + 1}`), 'GigabitEthernet0/1', 'GigabitEthernet0/2'];
    for (const p of ports) d.ifaces.push(newIface(p, 'phys', makeMac(name, i++), true));
    const v1 = newIface('Vlan1', 'svi', base, false);
    v1.adminUp = false;
    d.ifaces.push(v1);
  } else if (kind === 'router') {
    const ports = opts.ports ?? ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'GigabitEthernet0/2'];
    for (const p of ports) {
      const f = newIface(p, 'phys', makeMac(name, i++), false);
      f.adminUp = false; // router interfaces start shut down
      d.ifaces.push(f);
    }
  } else {
    d.ifaces.push(newIface('eth0', 'nic', makeMac(name, 1, '0050'), false));
    d.host = {};
  }
  return d;
}

export const findIface = (d: Device, name: string) => d.ifaces.find((f) => f.name.toLowerCase() === name.toLowerCase());

/** Interfaces in IOS display order: physical by slot/port, then subinterfaces under their parent, then Vlan, Loopback. */
export function sortIfaces(d: Device) {
  const rank = (f: Iface) => (f.kind === 'po' ? -1 : f.kind === 'phys' || f.kind === 'subif' || f.kind === 'nic' ? 0 : f.kind === 'svi' ? 2 : 1);
  const key = (f: Iface) => {
    const m = /^([A-Za-z-]+)([\d/]+)(?:\.(\d+))?$/.exec(f.name);
    if (!m) return [9, f.name];
    const typeRank = IF_TYPES.findIndex((t) => t.full === m[1]);
    return [typeRank, ...m[2].split('/').map(Number), m[3] ? Number(m[3]) : -1];
  };
  d.ifaces.sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r) return r;
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
      const x = ka[i] ?? -1;
      const y = kb[i] ?? -1;
      if (x !== y) return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    }
    return 0;
  });
}
