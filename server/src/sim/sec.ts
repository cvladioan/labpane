// Access lists for the simulator: parsing what the learner types, matching packets, and IOS-style display.
import { ipToInt, intToIp, isIp, type Acl, type AclEntry, type AddrSpec, type PortSpec } from './model.js';

export const ANY: AddrSpec = { ip: '0.0.0.0', wc: '255.255.255.255' };

const PORT_NAMES: Record<string, number> = {
  ftp: 21, 'ftp-data': 20, ssh: 22, telnet: 23, smtp: 25, domain: 53, tftp: 69, www: 80, http: 80, pop3: 110, ntp: 123,
  snmp: 161, snmptrap: 162, bgp: 179, https: 443, syslog: 514, bootps: 67, bootpc: 68, isakmp: 500,
};
const SHOW_NAMES: Record<number, string> = { 20: 'ftp-data', 21: 'ftp', 23: 'telnet', 25: 'smtp', 53: 'domain', 69: 'tftp', 80: 'www', 110: 'pop3', 123: 'ntp', 161: 'snmp', 162: 'snmptrap', 179: 'bgp', 514: 'syslog', 67: 'bootps', 68: 'bootpc', 500: 'isakmp' };
const ICMP_TYPES = ['echo', 'echo-reply', 'unreachable', 'time-exceeded', 'host-unreachable', 'net-unreachable', 'administratively-prohibited'];

export const isStdNumber = (n: number) => (n >= 1 && n <= 99) || (n >= 1300 && n <= 1999);
export const isExtNumber = (n: number) => (n >= 100 && n <= 199) || (n >= 2000 && n <= 2699);

const isWild = (s: string) => isIp(s);

/** Parse an ACE (everything after permit/deny). Returns the entry, or the index of the bad word. */
export function parseAce(kind: 'standard' | 'extended', action: 'permit' | 'deny', words: string[]): { e?: Omit<AclEntry, 'seq' | 'matches'>; bad?: number; msg?: string } {
  let i = 0;
  const addr = (): AddrSpec | undefined => {
    const w = words[i]?.toLowerCase();
    if (w === undefined) return undefined;
    if (w === 'any') {
      i++;
      return ANY;
    }
    if (w === 'host') {
      if (!isIp(words[i + 1] ?? '')) return undefined;
      const ip = words[i + 1];
      i += 2;
      return { ip, wc: '0.0.0.0' };
    }
    if (!isIp(w)) return undefined;
    if (words[i + 1] && isWild(words[i + 1])) {
      const wc = words[i + 1];
      i += 2;
      // IOS stores the address with the wildcard's bits cleared
      return { ip: intToIp((ipToInt(w) & ~ipToInt(wc)) >>> 0), wc };
    }
    i++;
    if (kind === 'standard') return { ip: w, wc: '0.0.0.0' };
    return undefined; // extended ACLs need a wildcard, host or any
  };
  const port = (): PortSpec | undefined => {
    const op = words[i]?.toLowerCase();
    if (!op || !['eq', 'neq', 'gt', 'lt', 'range'].includes(op)) return undefined;
    const one = (w: string | undefined) => (w === undefined ? NaN : /^\d+$/.test(w) ? Number(w) : PORT_NAMES[w.toLowerCase()] ?? NaN);
    const a = one(words[i + 1]);
    if (!(a >= 0 && a <= 65535)) return { op: 'eq', ports: [-1] };
    if (op === 'range') {
      const b = one(words[i + 2]);
      if (!(b >= a && b <= 65535)) return { op: 'eq', ports: [-1] };
      i += 3;
      return { op, ports: [a, b] };
    }
    i += 2;
    return { op: op as PortSpec['op'], ports: [a] };
  };
  if (kind === 'standard') {
    const src = addr();
    if (!src) return { bad: i };
    const e = { action, src, log: false } as Omit<AclEntry, 'seq' | 'matches'>;
    if (words[i]?.toLowerCase() === 'log') {
      e.log = true;
      i++;
    }
    return i < words.length ? { bad: i } : { e };
  }
  const proto = words[i]?.toLowerCase();
  if (!proto || !['ip', 'icmp', 'tcp', 'udp', 'gre', 'ospf'].includes(proto)) return { bad: i, msg: proto && /^\d+$/.test(proto) ? 'Protocol numbers are not modelled: use ip, icmp, tcp, udp, gre or ospf.' : undefined };
  i++;
  const e: Omit<AclEntry, 'seq' | 'matches'> = { action, proto: proto as AclEntry['proto'] };
  const src = addr();
  if (!src) return { bad: i };
  e.src = src;
  if (proto === 'tcp' || proto === 'udp') {
    const p = port();
    if (p?.ports[0] === -1) return { bad: i + 1 };
    if (p) e.sport = p;
  }
  const dst = addr();
  if (!dst) return { bad: i };
  e.dst = dst;
  if (proto === 'tcp' || proto === 'udp') {
    const p = port();
    if (p?.ports[0] === -1) return { bad: i + 1 };
    if (p) e.dport = p;
  }
  if (proto === 'icmp' && words[i] && ICMP_TYPES.includes(words[i].toLowerCase())) e.icmpType = words[i++].toLowerCase();
  if (proto === 'tcp' && words[i]?.toLowerCase() === 'established') {
    e.established = true;
    i++;
  }
  if (words[i]?.toLowerCase() === 'log') {
    e.log = true;
    i++;
  }
  return i < words.length ? { bad: i } : { e };
}

export function addEntry(acl: Acl, e: Omit<AclEntry, 'seq' | 'matches'>, seq?: number): string | undefined {
  if (seq !== undefined && acl.entries.some((x) => x.seq === seq)) return '% Duplicate sequence number';
  // An identical entry is not added twice
  if (e.action !== 'remark' && acl.entries.some((x) => fmtAce(acl, x) === fmtAce(acl, { ...e, seq: 0, matches: 0 }))) return undefined;
  const s = seq ?? (acl.entries.length ? Math.max(...acl.entries.map((x) => x.seq)) + 10 : 10);
  acl.entries.push({ ...e, seq: s, matches: 0 });
  acl.entries.sort((a, b) => a.seq - b.seq);
  return undefined;
}

const fmtAddr = (a: AddrSpec, std: boolean) => (a.wc === '255.255.255.255' ? 'any' : a.wc === '0.0.0.0' ? (std ? a.ip : `host ${a.ip}`) : std ? `${a.ip}, wildcard bits ${a.wc}` : `${a.ip} ${a.wc}`);
const fmtAddrCfg = (a: AddrSpec) => (a.wc === '255.255.255.255' ? 'any' : a.wc === '0.0.0.0' ? `host ${a.ip}` : `${a.ip} ${a.wc}`);
const fmtPort = (p: PortSpec) => `${p.op} ${p.ports.map((n) => SHOW_NAMES[n] ?? String(n)).join(' ')}`;

/** One entry as `show access-lists` prints it (without the sequence number). */
export function fmtAce(acl: Acl, e: AclEntry): string {
  if (e.action === 'remark') return `remark ${e.text}`;
  if (acl.kind === 'standard') return `${e.action === 'deny' ? 'deny  ' : 'permit'} ${fmtAddr(e.src!, true)}${e.log ? ' log' : ''}`.replace('permit any', 'permit any').replace(/^(permit|deny) +/, (m) => m);
  const parts = [e.action, e.proto!, fmtAddr(e.src!, false)];
  if (e.sport) parts.push(fmtPort(e.sport));
  parts.push(fmtAddr(e.dst!, false));
  if (e.dport) parts.push(fmtPort(e.dport));
  if (e.icmpType) parts.push(e.icmpType);
  if (e.established) parts.push('established');
  if (e.log) parts.push('log');
  return parts.join(' ');
}

/** One entry as the running-config writes it. */
export function cfgAce(acl: Acl, e: AclEntry): string {
  if (e.action === 'remark') return `remark ${e.text}`;
  const act = e.action === 'deny' ? 'deny  ' : 'permit';
  if (acl.kind === 'standard') return `${act} ${e.src!.wc === '0.0.0.0' ? e.src!.ip : fmtAddrCfg(e.src!)}${e.log ? ' log' : ''}`;
  const parts = [act, e.proto!, fmtAddrCfg(e.src!)];
  if (e.sport) parts.push(fmtPort(e.sport));
  parts.push(fmtAddrCfg(e.dst!));
  if (e.dport) parts.push(fmtPort(e.dport));
  if (e.icmpType) parts.push(e.icmpType);
  if (e.established) parts.push('established');
  if (e.log) parts.push('log');
  return parts.join(' ');
}

export interface PktView {
  src: string;
  dst: string;
  proto: 'icmp' | 'tcp' | 'udp' | 'gre' | 'ospf';
  icmpType?: string;
  sport?: number;
  dport?: number;
  ackOrRst?: boolean;
}

const addrHit = (a: AddrSpec, ip: string) => ((ipToInt(ip) & ~ipToInt(a.wc)) >>> 0) === ((ipToInt(a.ip) & ~ipToInt(a.wc)) >>> 0);
const portHit = (p: PortSpec | undefined, n: number | undefined) => {
  if (!p) return true;
  if (n === undefined) return false;
  const [a, b] = p.ports;
  return p.op === 'eq' ? n === a : p.op === 'neq' ? n !== a : p.op === 'gt' ? n > a : p.op === 'lt' ? n < a : n >= a && n <= b;
};

/** First matching entry decides; nothing matches = implicit deny. Counters go up like IOS. */
/** The first entry that matches a packet, without counting it (for explanations). */
export function aclMatch(acl: Acl | undefined, p: PktView): AclEntry | undefined {
  if (!acl) return undefined;
  for (const e of acl.entries) {
    if (e.action === 'remark') continue;
    let hit: boolean;
    if (acl.kind === 'standard') hit = addrHit(e.src!, p.src);
    else {
      hit = addrHit(e.src!, p.src) && addrHit(e.dst!, p.dst);
      if (hit && e.proto !== 'ip') hit = e.proto === p.proto;
      if (hit && (e.proto === 'tcp' || e.proto === 'udp')) hit = portHit(e.sport, p.sport) && portHit(e.dport, p.dport);
      if (hit && e.proto === 'icmp' && e.icmpType) hit = e.icmpType === p.icmpType || (e.icmpType === 'unreachable' && p.icmpType === 'unreachable');
      if (hit && e.established) hit = !!p.ackOrRst;
    }
    if (hit) return e;
  }
  return undefined;
}

export function aclCheck(acl: Acl | undefined, p: PktView): boolean {
  if (!acl) return true; // an applied but undefined ACL permits everything
  const e = aclMatch(acl, p);
  if (!e) return false;
  e.matches++;
  return e.action === 'permit';
}
