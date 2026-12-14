// IP services for the simulator: NAT/PAT, HSRP, NTP and syslog forwarding.
import { findIface, ipToInt, intToIp, maskToLen, sameNet, type Device, type HsrpGroup, type Iface, type NatEntry, type SimState, type VrrpGroup } from './model.js';
import { aclCheck } from './sec.js';
import { emitLog, protoUp, probe, timestamp, isSw, type Pkt, type L3If } from './net.js';

// ---------- NAT ----------

const portOf = (p: Pkt, side: 'src' | 'dst') => (p.proto === 'icmp' ? p.id : side === 'src' ? p.l4?.sport : p.l4?.dport);
const withPort = (p: Pkt, side: 'src' | 'dst', port: number | undefined): Pkt => {
  if (port === undefined) return p;
  if (p.proto === 'icmp') return { ...p, id: port };
  return { ...p, l4: { ...p.l4!, ...(side === 'src' ? { sport: port } : { dport: port }) } };
};

/** Outside to inside: translate the destination (before routing). */
export function natIn(d: Device, pkt: Pkt): Pkt {
  const nat = d.nat;
  if (!nat) return pkt;
  const port = portOf(pkt, 'dst');
  const isErr = pkt.proto === 'icmp' && pkt.icmp?.type !== 'echo-reply' && pkt.icmp?.type !== 'echo';
  let e = nat.trans.find((t) => t.ig === pkt.dst && t.proto !== 'any' && t.proto === pkt.proto && t.igp === port);
  if (!e && isErr) e = nat.trans.find((t) => t.ig === pkt.dst && t.igp === pkt.id) ?? nat.trans.filter((t) => t.ig === pkt.dst).at(-1);
  if (!e) {
    // static entries: full address, or a static port forward
    const s = nat.statics.find((x) => x.global === pkt.dst && (!x.proto || (x.proto === pkt.proto && x.gport === port)));
    if (!s) return pkt;
    nat.hits++;
    let out: Pkt = { ...pkt, dst: s.local };
    if (s.proto) out = withPort(out, 'dst', s.lport);
    return out;
  }
  nat.hits++;
  e.at = Date.now();
  let out: Pkt = { ...pkt, dst: e.il };
  if (e.proto !== 'any' && !isErr) out = withPort(out, 'dst', e.ilp);
  else if (isErr && e.ilp !== undefined && e.proto === 'icmp') out = { ...out, id: e.ilp };
  return out;
}

/** Inside to outside: translate the source (after routing). Returns the packet, or null to drop it. */
export function natOut(d: Device, pkt: Pkt, outIf: L3If, now: number): Pkt | null {
  const nat = d.nat;
  if (!nat) return pkt;
  const port = portOf(pkt, 'src');
  const proto = pkt.proto === 'gre' ? 'any' : pkt.proto;
  // an existing translation
  const ext = nat.trans.find((t) => t.il === pkt.src && t.proto === proto && t.ilp === port && t.ol === pkt.dst);
  if (ext) {
    nat.hits++;
    ext.at = now;
    return withPort({ ...pkt, src: ext.ig }, 'src', ext.igp);
  }
  // static NAT (and static port forwards, matched on the inside port)
  const s = nat.statics.find((x) => x.local === pkt.src && (!x.proto || (x.proto === proto && x.lport === port)));
  if (s) {
    nat.hits++;
    let out: Pkt = { ...pkt, src: s.global };
    if (s.proto) out = withPort(out, 'src', s.gport);
    if (!s.proto && (proto === 'tcp' || proto === 'udp' || proto === 'icmp')) addTrans(nat.trans, { proto, il: pkt.src, ilp: port, ig: s.global, igp: port, ol: pkt.dst, olp: portOf(pkt, 'dst'), at: now });
    return out;
  }
  const view = { src: pkt.src, dst: pkt.dst, proto: pkt.proto, sport: pkt.l4?.sport, dport: pkt.l4?.dport };
  for (const r of nat.rules) {
    const acl = d.acls?.[r.acl];
    if (!acl || !aclCheck(acl, view)) continue;
    let ig: string | undefined;
    if (r.iface) {
      if (outIf.iface.name !== r.iface) continue;
      ig = outIf.ip;
    } else if (r.pool) {
      const pool = nat.pools[r.pool];
      if (!pool) continue;
      // one address per inside host (without overload), reusing an existing one
      ig = nat.trans.find((t) => t.il === pkt.src && !t.static && inPool(pool, t.ig))?.ig;
      if (!ig) {
        for (let n = ipToInt(pool.start); n <= ipToInt(pool.end); n++) {
          const cand = intToIp(n);
          const used = nat.trans.some((t) => t.ig === cand && t.il !== pkt.src);
          if (!used || r.overload) {
            ig = cand;
            break;
          }
        }
      }
      if (!ig) {
        nat.misses++;
        return null;
      }
    }
    if (!ig) continue;
    nat.misses++; // a new translation is a miss in IOS counters
    let igp = port;
    if (r.overload && port !== undefined) {
      while (nat.trans.some((t) => t.ig === ig && t.proto === proto && t.igp === igp && t.il !== pkt.src)) igp = (igp! + 1) % 65536 || 1024;
    }
    if (!r.overload && !nat.trans.some((t) => t.il === pkt.src && t.ig === ig && t.proto === 'any')) addTrans(nat.trans, { proto: 'any', il: pkt.src, ig, at: now });
    addTrans(nat.trans, { proto, il: pkt.src, ilp: port, ig, igp, ol: pkt.dst, olp: portOf(pkt, 'dst'), at: now });
    return withPort({ ...pkt, src: ig }, 'src', igp);
  }
  return pkt; // not matched by any rule: forwarded untranslated
}

const inPool = (p: { start: string; end: string }, ip: string) => ipToInt(ip) >= ipToInt(p.start) && ipToInt(ip) <= ipToInt(p.end);
function addTrans(list: NatEntry[], e: NatEntry) {
  list.push(e);
  if (list.length > 500) list.splice(0, list.length - 500);
}

// ---------- HSRP ----------

export const vmacOf = (f: Iface, grp: number) =>
  f.hsrpVer === 2 ? `0000.0c9f.f${grp.toString(16).padStart(3, '0')}` : `0000.0c07.ac${grp.toString(16).padStart(2, '0')}`;

export function hsrpPrio(st: SimState, d: Device, g: HsrpGroup) {
  let p = g.prio ?? 100;
  for (const t of g.track ?? []) {
    const f = findIface(d, t.iface);
    if (f && !protoUp(st, d, f)) p -= t.dec;
  }
  return Math.max(0, p);
}

interface Member { d: Device; f: Iface; g: HsrpGroup; grp: number; prio: number; ip: string }

/** All HSRP groups, keyed by subnet and group number. */
function hsrpGroups(st: SimState) {
  const groups = new Map<string, Member[]>();
  for (const d of Object.values(st.devices)) {
    if (d.kind !== 'router' && d.kind !== 'l3switch') continue;
    for (const f of d.ifaces) {
      if (!f.hsrp || !f.ip || !f.mask) continue;
      for (const [k, g] of Object.entries(f.hsrp)) {
        const key = `${intToIp((ipToInt(f.ip) & ipToInt(f.mask)) >>> 0)}/${maskToLen(f.mask)}|${k}`;
        const list = groups.get(key) ?? [];
        list.push({ d, f, g, grp: Number(k), prio: hsrpPrio(st, d, g), ip: f.ip });
        groups.set(key, list);
      }
    }
  }
  return groups;
}

const better = (a: Member, b: Member) => a.prio > b.prio || (a.prio === b.prio && ipToInt(a.ip) > ipToInt(b.ip));

/** Run the HSRP election (converged, but preempt-aware: a better router only takes over if it preempts). */
export function hsrpUpdate(st: SimState, now: number) {
  vrrpUpdate(st, now);
  for (const members of hsrpGroups(st).values()) {
    const vip = members.find((m) => m.g.ip)?.g.ip;
    const live = members.filter((m) => protoUp(st, m.d, m.f) && vip);
    const set = (m: Member, s: HsrpGroup['state']) => {
      const was = m.g.state ?? 'Init';
      if (was === s) return;
      m.g.state = s;
      m.g.changes = (m.g.changes ?? 0) + 1;
      m.g.at = now;
      if (s === 'Init' && was === 'Init') return;
      emitLog(st, m.d.name, `*${timestamp(now)}: %HSRP-5-STATECHANGE: ${m.f.name} Grp ${m.grp} state ${was === 'Init' ? 'Speak' : was} -> ${s}`);
    };
    for (const m of members) if (!live.includes(m)) set(m, 'Init');
    if (!live.length) continue;
    let active = live.filter((m) => m.g.state === 'Active').sort((a, b) => (better(a, b) ? -1 : 1))[0];
    const best = [...live].sort((a, b) => (better(a, b) ? -1 : 1))[0];
    if (!active) active = best;
    else if (best !== active && best.g.preempt && better(best, active)) active = best;
    const prevActive = live.find((m) => m.g.state === 'Active');
    const rest = live.filter((m) => m !== active).sort((a, b) => (better(a, b) ? -1 : 1));
    if (prevActive && prevActive !== active) set(prevActive, 'Standby');
    set(active, 'Active');
    rest.forEach((m, i) => set(m, i === 0 ? 'Standby' : 'Listen'));
    if (prevActive !== active) {
      // the new active router's gratuitous ARP moves the virtual MAC in every switch
      const vm = vmacOf(active.f, active.grp);
      for (const d of Object.values(st.devices)) if (isSw(d)) d.mac = d.mac.filter((e) => e.mac !== vm);
    }
  }
}

/** Virtual addresses this interface answers for (it is Active). */
export function activeVips(d: Device, f: Iface): { ip: string; mac: string; grp: number }[] {
  const out: { ip: string; mac: string; grp: number }[] = [];
  for (const [k, g] of Object.entries(f.hsrp ?? {})) {
    if (g.state !== 'Active') continue;
    const vip = g.ip ?? groupVip(d, f, Number(k));
    if (vip) out.push({ ip: vip, mac: vmacOf(f, Number(k)), grp: Number(k) });
  }
  for (const [k, g] of Object.entries(f.vrrp ?? {})) {
    if (g.state === 'Master' && g.ip) out.push({ ip: g.ip, mac: vrrpMac(Number(k)), grp: Number(k) });
  }
  return out;
}

// ---------- VRRP (RFC 5798 behaviour, IOS 15 commands: vrrp N ip / priority / preempt) ----------

export const vrrpMac = (grp: number) => `0000.5e00.01${grp.toString(16).padStart(2, '0')}`;
/** The owner of the virtual address (it is the interface's own address) always has priority 255. */
export const vrrpPrio = (f: Iface, g: VrrpGroup) => (g.ip && g.ip === f.ip ? 255 : g.prio ?? 100);
/** Master down interval in ms: 3 advertisements plus the skew time (256 - priority) / 256 s. */
export const vrrpDownMs = (prio: number) => 3000 + Math.floor(((256 - prio) * 1000) / 256);

interface VMember { d: Device; f: Iface; g: VrrpGroup; grp: number; prio: number; ip: string }
function vrrpGroups(st: SimState) {
  const groups = new Map<string, VMember[]>();
  for (const d of Object.values(st.devices)) {
    if (d.kind !== 'router' && d.kind !== 'l3switch') continue;
    for (const f of d.ifaces) {
      if (!f.vrrp || !f.ip || !f.mask) continue;
      for (const [k, g] of Object.entries(f.vrrp)) {
        const key = `${intToIp((ipToInt(f.ip) & ipToInt(f.mask)) >>> 0)}/${maskToLen(f.mask)}|${k}`;
        const list = groups.get(key) ?? [];
        list.push({ d, f, g, grp: Number(k), prio: vrrpPrio(f, g), ip: f.ip });
        groups.set(key, list);
      }
    }
  }
  return groups;
}
const vBetter = (a: VMember, b: VMember) => a.prio > b.prio || (a.prio === b.prio && ipToInt(a.ip) > ipToInt(b.ip));

/** The VRRP election: highest priority (then highest primary address) is Master; a better router preempts unless told not to. */
export function vrrpUpdate(st: SimState, now: number) {
  for (const members of vrrpGroups(st).values()) {
    // a member only takes part when its interface is up and it knows the virtual address
    const live = members.filter((m) => protoUp(st, m.d, m.f) && m.g.ip);
    const set = (m: VMember, s: VrrpGroup['state']) => {
      const was = m.g.state ?? 'Init';
      if (was === s) return;
      m.g.state = s;
      m.g.changes = (m.g.changes ?? 0) + 1;
      m.g.at = now;
      emitLog(st, m.d.name, `*${timestamp(now)}: %VRRP-6-STATECHANGE: ${m.f.name.replace('GigabitEthernet', 'Gi').replace('FastEthernet', 'Fa').replace('Vlan', 'Vl')} Grp ${m.grp} state ${was} -> ${s}`);
    };
    for (const m of members) if (!live.includes(m)) set(m, 'Init');
    if (!live.length) continue;
    const sorted = [...live].sort((a, b) => (vBetter(a, b) ? -1 : 1));
    const best = sorted[0];
    let master = live.find((m) => m.g.state === 'Master');
    // two routers with different virtual addresses do not agree on the group: each sees itself alone
    if (!master || (best !== master && (best.g.preempt ?? true) && vBetter(best, master)) || best.prio === 255) master = best;
    for (const m of live) if (m !== master && (m.g.state ?? 'Init') === 'Init') set(m, 'Backup');
    for (const m of live) if (m !== master && m.g.state === 'Master') set(m, 'Backup');
    if ((master.g.state ?? 'Init') === 'Init') set(master, 'Backup');
    if (master.g.state !== 'Master') {
      // the new master's gratuitous ARP moves the virtual MAC in every switch
      const vm = vrrpMac(master.grp);
      for (const d of Object.values(st.devices)) if (isSw(d)) d.mac = d.mac.filter((e) => e.mac !== vm);
    }
    set(master, 'Master');
  }
}

/** Who is master in this interface's VRRP group, for show vrrp. */
export function vrrpPeers(st: SimState, f: Iface, grp: number) {
  const key = `${intToIp((ipToInt(f.ip!) & ipToInt(f.mask!)) >>> 0)}/${maskToLen(f.mask!)}|${grp}`;
  const members = vrrpGroups(st).get(key) ?? [];
  return { master: members.find((m) => m.g.state === 'Master'), members };
}
const groupVip = (d: Device, f: Iface, grp: number) => f.hsrp?.[String(grp)]?.ip;

/** Who is active/standby in this interface's group, for show standby. */
export function hsrpPeers(st: SimState, d: Device, f: Iface, grp: number) {
  const key = `${intToIp((ipToInt(f.ip!) & ipToInt(f.mask!)) >>> 0)}/${maskToLen(f.mask!)}|${grp}`;
  const members = hsrpGroups(st).get(key) ?? [];
  const vip = members.find((m) => m.g.ip)?.g.ip;
  const act = members.find((m) => m.g.state === 'Active');
  const sby = members.find((m) => m.g.state === 'Standby');
  return { vip, active: act, standby: sby, me: members.find((m) => m.d === d && m.f === f) };
}

// ---------- NTP ----------

export interface NtpState { synced: boolean; stratum: number; ref?: string; peers: { ip: string; st: number; ok: boolean; ref: string }[] }

export function ntpState(st: SimState, d: Device, now: number, depth = 0): NtpState {
  const peers: NtpState['peers'] = [];
  let best: { ip: string; st: number } | undefined;
  for (const ip of d.ntp?.servers ?? []) {
    const target = Object.values(st.devices).find((x) => x.ifaces.some((f) => f.ip === ip) || x.host?.ip === ip);
    let s = 16;
    let ref = '.INIT.';
    if (target && depth < 6 && target !== d) {
      const ok = probe(st, d, ip, { now })?.type === 'echo-reply' || probe(st, d, ip, { now })?.type === 'echo-reply';
      if (ok) {
        const t = target.kind === 'host' ? { synced: !!target.host?.services?.includes(123), stratum: 1, ref: '.GPS.' } : ntpState(st, target, now, depth + 1);
        if (t.synced) {
          s = t.stratum;
          ref = target.kind === 'host' ? '.GPS.' : t.ref ?? '127.127.1.1';
        }
      }
    }
    peers.push({ ip, st: s, ok: s < 16, ref });
    if (s < 16 && (!best || s < best.st)) best = { ip, st: s };
  }
  if (best) return { synced: true, stratum: best.st + 1, ref: best.ip, peers };
  if (d.ntp?.master) return { synced: true, stratum: d.ntp.master, ref: '127.127.1.1', peers };
  return { synced: false, stratum: 16, peers };
}

// ---------- syslog ----------

export const SEVERITY = ['emergencies', 'alerts', 'critical', 'errors', 'warnings', 'notifications', 'informational', 'debugging'];

/** Send log lines to the configured syslog servers that can be reached and accept them (trap level). */
export function forwardSyslog(st: SimState, d: Device, lines: string[], now: number) {
  const lg = d.logging;
  if (!lg?.hosts.length || !lines.length) return;
  const trap = lg.trap ?? 6;
  const keep = lines.filter((l) => {
    const m = /%[A-Z0-9_]+-(\d)-/.exec(l);
    return !m || Number(m[1]) <= trap;
  });
  if (!keep.length) return;
  for (const ip of lg.hosts) {
    const target = Object.values(st.devices).find((x) => x.kind === 'host' && x.host?.ip === ip);
    if (!target || !target.host?.services?.includes(514)) continue;
    if (probe(st, d, ip, { now })?.type !== 'echo-reply' && probe(st, d, ip, { now })?.type !== 'echo-reply') continue;
    const buf = (target.host.syslog ??= []);
    const src = d.ifaces.find((f) => f.ip && sameNet(ip, f.ip, f.mask ?? '255.255.255.255'))?.ip ?? d.hostname;
    for (const l of keep) buf.push(`${src}: ${l.replace(/^\*/, '')}`);
    if (buf.length > 200) buf.splice(0, buf.length - 200);
  }
}
