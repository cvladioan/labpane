// The simulator's data plane: link and protocol state, DTP, EtherChannel, spanning tree, VLAN switching, ARP and IPv4 forwarding.
import {
  allowedSet, findIface, ipToInt, intToIp, maskToLen, network, sameNet, shortIf,
  type Device, type Iface, type SimState, type StaticRoute, type ChannelMode,
} from './model.js';
import { aclCheck, aclMatch, fmtAce } from './sec.js';
import type { Recorder } from './trace.js';
import { activeVips, forwardSyslog, hsrpUpdate, natIn, natOut } from './svc.js';
import { ospfUpdate } from './ospf.js';
import { ALL_NODES, ALL_ROUTERS, fmt6, inPrefix6, isIp6, isLinkLocal, isMcastMac, isMulticast6, linkLocalOf, mcastMac, net6, norm6, parse6, solicited, withEui } from './v6.js';

export const BCAST = 'ffff.ffff.ffff';
const MAC_AGE_MS = 300_000;

// ---------- topology and state ----------

export const isSw = (d: Device) => d.kind === 'switch' || d.kind === 'l3switch';

export function peerOf(st: SimState, d: Device, f: Iface): [Device, Iface] | undefined {
  for (const l of st.links) {
    for (const [x, y] of [[l.a, l.b], [l.b, l.a]] as const) {
      if (x[0] === d.name && x[1] === f.name) {
        const pd = st.devices[y[0]];
        const pf = pd && findIface(pd, y[1]);
        return pd && pf ? [pd, pf] : undefined;
      }
    }
  }
  return undefined;
}

export const parentOf = (d: Device, f: Iface) => (f.kind === 'subif' ? findIface(d, f.name.split('.')[0]) : undefined);
export const vlanExists = (d: Device, v: number) => !!d.vlans[String(v)] && v < 1002;
export const baseMac = (d: Device) => d.ifaces.find((f) => f.kind === 'svi')?.mac ?? d.ifaces[0].mac;

/** Physical layer: cable present, both ends not shut down and not err-disabled. */
export function physUp(st: SimState, d: Device, f: Iface): boolean {
  if (f.kind !== 'phys' && f.kind !== 'nic') return false;
  if (!f.adminUp || f.errDisabled) return false;
  const p = peerOf(st, d, f);
  return !!p && p[1].adminUp && !p[1].errDisabled && !!negotiate(f, p[1]);
}

/** Highest speed a port can run (Mb/s). PC NICs are gigabit. */
export const capSpeed = (f: Iface) => (f.kind === 'nic' || f.name.startsWith('Gigabit') ? 1000 : f.name.startsWith('Fast') ? 100 : 10);

/**
 * What the two ends of a cable settle on, seen from `f`. A fixed speed on one end is sensed by an auto end
 * (parallel detection), but duplex cannot be: an auto end facing a fixed duplex falls back to half duplex
 * at 10/100 Mb/s and full at 1000. Different speeds mean no link (undefined).
 */
export function negotiate(f: Iface, pf: Iface): { speed: number; duplex: 'full' | 'half'; autoSpeed: boolean; autoDuplex: boolean } | undefined {
  const sp = (x: Iface, y: Iface) => (x.speed ? Number(x.speed) : y.speed ? Number(y.speed) : Math.min(capSpeed(x), capSpeed(y)));
  const a = sp(f, pf);
  const b = sp(pf, f);
  if (a !== b || a > capSpeed(f) || a > capSpeed(pf)) return undefined;
  const duplex = (f.duplex as 'full' | 'half' | undefined) ?? (pf.duplex ? (a >= 1000 ? 'full' : 'half') : 'full');
  return { speed: a, duplex, autoSpeed: !f.speed, autoDuplex: !f.duplex };
}

/** Duplex mismatch on a working link: the half-duplex end sees late collisions, the full-duplex end CRC errors and runts. */
export function duplexMismatch(st: SimState, d: Device, f: Iface): 'half' | 'full' | undefined {
  const p = peerOf(st, d, f);
  if (!p || !physUp(st, d, f)) return undefined;
  const mine = negotiate(f, p[1])!;
  const theirs = negotiate(p[1], f)!;
  return mine.duplex === theirs.duplex ? undefined : mine.duplex;
}

// ---------- EtherChannel ----------

export const poOf = (d: Device, f: Iface) => (f.channel ? findIface(d, `Port-channel${f.channel.group}`) : undefined);
export const channelProto = (m: ChannelMode) => (m === 'active' || m === 'passive' ? 'LACP' : m === 'desirable' || m === 'auto' ? 'PAgP' : '-');
const modesMatch = (a: ChannelMode, b: ChannelMode) =>
  (a === 'on' && b === 'on') ||
  (a === 'active' && (b === 'active' || b === 'passive')) ||
  (a === 'passive' && b === 'active') ||
  (a === 'desirable' && (b === 'desirable' || b === 'auto')) ||
  (a === 'auto' && b === 'desirable');

/** The layer 2 settings a member must share with its port-channel. */
export const L2_FIELDS = ['switchport', 'mode', 'accessVlan', 'nativeVlan', 'allowed', 'nonegotiate', 'trunkEncap'] as const;
export const sameL2 = (a: Iface, b: Iface) => L2_FIELDS.every((k) => (a[k] ?? null) === (b[k] ?? null));

/** Member state as in show etherchannel summary: P bundled, s suspended, I stand-alone, D down. */
export function bundleState(st: SimState, d: Device, f: Iface): 'P' | 's' | 'I' | 'D' | undefined {
  if (!f.channel) return undefined;
  const po = poOf(d, f);
  if (!po || !physUp(st, d, f)) return 'D';
  const peer = peerOf(st, d, f);
  const negotiating = f.channel.mode !== 'on';
  const ok = (dd: Device, ff: Iface, pd: Device, pf: Iface) => {
    const p = poOf(dd, ff);
    if (!p || !ff.channel || !pf.channel || !modesMatch(ff.channel.mode, pf.channel.mode) || !sameL2(ff, p) || !p.adminUp) return false;
    // Every bundled member of this group must lead to the same port-channel on the same neighbour.
    for (const m of dd.ifaces) {
      if (m === ff || m.channel?.group !== ff.channel.group || !physUp(st, dd, m)) continue;
      const q = peerOf(st, dd, m);
      if (q && (q[0] !== pd || q[1].channel?.group !== pf.channel.group)) return false;
    }
    return true;
  };
  if (!peer || !isSw(peer[0])) return negotiating ? 'I' : 's';
  if (ok(d, f, peer[0], peer[1]) && ok(peer[0], peer[1], d, f)) return 'P';
  if (!peer[1].channel || !modesMatch(f.channel.mode, peer[1].channel.mode)) return negotiating ? 'I' : 's';
  return 's';
}

export const members = (st: SimState, d: Device, po: Iface, state: 'P' | 'any' = 'P') =>
  d.ifaces.filter((m) => m.kind === 'phys' && m.channel && `Port-channel${m.channel.group}` === po.name && (state === 'any' || bundleState(st, d, m) === 'P'));

/** The port that switching and STP see for this physical port: its port-channel when bundled. */
export function logicalOf(st: SimState, d: Device, f: Iface): Iface | undefined {
  if (f.kind === 'phys' && f.channel) {
    const s = bundleState(st, d, f);
    if (s === 'P') return poOf(d, f);
    return s === 'I' ? f : undefined;
  }
  return f;
}

/** Ports that take part in switching: switchports not bundled, and layer 2 port-channels. */
export function l2Ports(st: SimState, d: Device): Iface[] {
  if (!isSw(d)) return [];
  return d.ifaces.filter((f) => f.switchport && ((f.kind === 'phys' && logicalOf(st, d, f) === f) || f.kind === 'po'));
}

/** Link state of a port as switching sees it (a port-channel is up while one member is bundled). */
export function linkUp(st: SimState, d: Device, f: Iface): boolean {
  if (f.kind === 'po') return f.adminUp && members(st, d, f).length > 0;
  return physUp(st, d, f);
}

/** The logical port at the other end (for DTP and STP). */
export function peerLogical(st: SimState, d: Device, f: Iface): [Device, Iface] | undefined {
  const phys = f.kind === 'po' ? members(st, d, f)[0] : f;
  const p = phys && peerOf(st, d, phys);
  if (!p) return undefined;
  const l = logicalOf(st, p[0], p[1]);
  return l ? [p[0], l] : undefined;
}

/** Operational switchport mode after DTP. */
export function opMode(st: SimState, d: Device, f: Iface): 'access' | 'trunk' {
  if (f.mode === 'access') return 'access';
  if (f.mode === 'trunk') return 'trunk';
  const p = peerLogical(st, d, f);
  const peer = p && p[1].switchport && isSw(p[0]) ? p[1] : undefined;
  if (!peer || !linkUp(st, d, f)) return 'access';
  const peerSendsTrunk = (peer.mode === 'trunk' && !peer.nonegotiate) || peer.mode === 'dynamic desirable';
  if (f.mode === 'dynamic desirable') return peerSendsTrunk || peer.mode === 'dynamic auto' ? 'trunk' : 'access';
  return peerSendsTrunk ? 'trunk' : 'access'; // dynamic auto
}

/** Is this (logical) switchport a member of `vlan` right now? Spanning tree may still block it. */
export function carries(st: SimState, d: Device, f: Iface, vlan: number): boolean {
  if (!f.switchport || (f.kind !== 'phys' && f.kind !== 'po') || !linkUp(st, d, f) || !vlanExists(d, vlan)) return false;
  if (f.kind === 'phys' && logicalOf(st, d, f) !== f) return false;
  return opMode(st, d, f) === 'access' ? f.accessVlan === vlan : allowedSet(f.allowed).has(vlan);
}

/** Line protocol. */
export function protoUp(st: SimState, d: Device, f: Iface): boolean {
  if (!f.adminUp) return false;
  switch (f.kind) {
    case 'phys':
    case 'nic':
      return physUp(st, d, f);
    case 'po':
      return linkUp(st, d, f);
    case 'subif': {
      const p = parentOf(d, f);
      return !!p && physUp(st, d, p);
    }
    case 'loop':
      return true;
    case 'tunnel':
      return tunnelUp(st, d, f);
    case 'svi': {
      const v = Number(f.name.slice(4));
      return vlanExists(d, v) && l2Ports(st, d).some((p) => carries(st, d, p, v));
    }
  }
}

export type IfStatus = 'up' | 'down' | 'administratively down';
export const lineStatus = (st: SimState, d: Device, f: Iface): IfStatus =>
  !f.adminUp ? 'administratively down' : f.kind === 'svi' || f.kind === 'subif' || f.kind === 'po' ? (protoUp(st, d, f) ? 'up' : 'down') : f.kind === 'loop' || f.kind === 'tunnel' || physUp(st, d, f) ? 'up' : 'down';

// ---------- spanning tree (PVST+ / Rapid PVST+), computed in its converged state ----------

export interface StpPort {
  port: string;
  role: 'Root' | 'Desg' | 'Altn';
  state: 'FWD' | 'BLK' | 'BKN';
  cost: number;
  prio: number;
  num: number;
  edge: boolean;
  p2p: boolean;
  inc?: 'ROOT_Inc';
}
export interface StpBridge {
  dev: string;
  prio: number; // priority + VLAN (extended system ID)
  mac: string;
  rootPrio: number;
  rootMac: string;
  rootCost: number;
  rootPort?: string;
  ports: StpPort[];
}

export const stpPrio = (d: Device, v: number) => d.stp?.prio?.[String(v)] ?? 32768;
export const stpOn = (d: Device, v: number) => isSw(d) && vlanExists(d, v) && !(d.stp?.off ?? []).includes(v);
export function portNum(d: Device, f: Iface) {
  if (f.kind === 'po') return 64 + Number(f.name.slice('Port-channel'.length));
  return d.ifaces.filter((x) => x.kind === 'phys').indexOf(f) + 1;
}
function bwMbps(d: Device, f: Iface): number {
  if (f.speed) return Number(f.speed);
  return f.name.startsWith('Gigabit') ? 1000 : f.name.startsWith('Fast') ? 100 : 10;
}
export function portCost(st: SimState, d: Device, f: Iface, v: number): number {
  const set = f.stp?.vlanCost?.[String(v)] ?? f.stp?.cost;
  if (set) return set;
  const bw = f.kind === 'po' ? members(st, d, f).reduce((a, m) => a + bwMbps(d, m), 0) : bwMbps(d, f);
  return bw >= 10000 ? 2 : bw >= 2000 ? 3 : bw >= 1000 ? 4 : bw >= 400 ? 8 : bw >= 300 ? 9 : bw >= 200 ? 12 : bw >= 100 ? 19 : 100;
}
export const portPrio = (f: Iface, v: number) => f.stp?.vlanPrio?.[String(v)] ?? f.stp?.prio ?? 128;
export function portfastOn(st: SimState, d: Device, f: Iface) {
  const pf = f.stp?.portfast;
  if (pf === 'disable') return false;
  if (pf === 'trunk') return true;
  const access = opMode(st, d, f) === 'access';
  return access && (pf === 'edge' || !!d.stp?.portfastDefault);
}
export const bpduGuardOn = (st: SimState, d: Device, f: Iface) => f.stp?.bpduguard ?? (!!d.stp?.bpduguardDefault && portfastOn(st, d, f));

const bidLess = (a: { prio: number; mac: string }, b: { prio: number; mac: string }) => a.prio < b.prio || (a.prio === b.prio && a.mac < b.mac);

/** One spanning-tree instance (one VLAN), solved for every switch at once. */
export function stpVlan(st: SimState, v: number): Map<string, StpBridge> {
  const nodes = Object.values(st.devices).filter((d) => stpOn(d, v));
  const excluded = new Set<string>(); // root-inconsistent ports, taken out of the tree
  let result = new Map<string, StpBridge>();
  for (let round = 0; round < 4; round++) {
    const bid = (d: Device) => ({ prio: stpPrio(d, v) + v, mac: baseMac(d) });
    const ports = new Map<string, Iface[]>();
    for (const d of nodes) ports.set(d.name, l2Ports(st, d).filter((p) => carries(st, d, p, v) && !excluded.has(`${d.name}|${p.name}`)));
    // Segments between two STP switches
    type Seg = { a: Device; pa: Iface; b: Device; pb: Iface };
    const segs: Seg[] = [];
    const segOf = new Map<string, Seg>();
    for (const d of nodes) {
      for (const p of ports.get(d.name)!) {
        if (segOf.has(`${d.name}|${p.name}`)) continue;
        const q = peerLogical(st, d, p);
        if (!q || !ports.get(q[0].name)?.includes(q[1])) continue;
        const s = { a: d, pa: p, b: q[0], pb: q[1] };
        segs.push(s);
        segOf.set(`${d.name}|${p.name}`, s);
        segOf.set(`${q[0].name}|${q[1].name}`, s);
      }
    }
    // Root election per connected component, then least-cost paths (802.1D tie-breaks).
    type Best = { cost: number; root: { prio: number; mac: string }; sender: { prio: number; mac: string }; sport: number; own: number; port?: string };
    const best = new Map<string, Best>();
    for (const d of nodes) best.set(d.name, { cost: 0, root: bid(d), sender: bid(d), sport: 0, own: 0 });
    const better = (x: Best, y: Best) => {
      if (bidLess(x.root, y.root)) return true;
      if (bidLess(y.root, x.root)) return false;
      if (x.cost !== y.cost) return x.cost < y.cost;
      if (bidLess(x.sender, y.sender)) return true;
      if (bidLess(y.sender, x.sender)) return false;
      if (x.sport !== y.sport) return x.sport < y.sport;
      return x.own < y.own;
    };
    for (let i = 0; i <= nodes.length; i++) {
      let changed = false;
      for (const s of segs) {
        for (const [snd, sp, rcv, rp] of [[s.a, s.pa, s.b, s.pb], [s.b, s.pb, s.a, s.pa]] as const) {
          const bs = best.get(snd.name)!;
          const cand: Best = { cost: bs.cost + portCost(st, rcv, rp, v), root: bs.root, sender: bid(snd), sport: (portPrio(sp, v) << 12) + portNum(snd, sp), own: (portPrio(rp, v) << 12) + portNum(rcv, rp), port: rp.name };
          const cur = best.get(rcv.name)!;
          if (better(cand, cur)) {
            best.set(rcv.name, cand);
            changed = true;
          }
        }
      }
      if (!changed) break;
    }
    // Port roles
    result = new Map();
    const newlyInc: string[] = [];
    for (const d of nodes) {
      const b = best.get(d.name)!;
      const br: StpBridge = { dev: d.name, ...bid(d), rootPrio: b.root.prio, rootMac: b.root.mac, rootCost: b.port ? b.cost : 0, rootPort: b.port, ports: [] };
      for (const p of ports.get(d.name)!) {
        const cost = portCost(st, d, p, v);
        const base = { port: p.name, cost, prio: portPrio(p, v), num: portNum(d, p), p2p: true };
        const seg = segOf.get(`${d.name}|${p.name}`);
        if (!seg) {
          br.ports.push({ ...base, role: 'Desg', state: 'FWD', edge: portfastOn(st, d, p) });
          continue;
        }
        const [o, op] = seg.a === d ? [seg.b, seg.pb] : [seg.a, seg.pa];
        const mine = { cost: b.port ? b.cost : 0, bid: bid(d), port: (portPrio(p, v) << 12) + portNum(d, p) };
        const ob = best.get(o.name)!;
        const theirs = { cost: ob.port ? ob.cost : 0, bid: bid(o), port: (portPrio(op, v) << 12) + portNum(o, op) };
        const iWin = mine.cost < theirs.cost || (mine.cost === theirs.cost && (bidLess(mine.bid, theirs.bid) || (mine.bid.mac === theirs.bid.mac && mine.bid.prio === theirs.bid.prio && mine.port < theirs.port)));
        if (iWin) br.ports.push({ ...base, role: 'Desg', state: 'FWD', edge: false });
        else if (p.stp?.rootGuard) {
          br.ports.push({ ...base, role: 'Desg', state: 'BKN', edge: false, inc: 'ROOT_Inc' });
          newlyInc.push(`${d.name}|${p.name}`);
        } else if (b.port === p.name) br.ports.push({ ...base, role: 'Root', state: 'FWD', edge: false });
        else br.ports.push({ ...base, role: 'Altn', state: 'BLK', edge: false });
      }
      result.set(d.name, br);
    }
    const fresh = newlyInc.filter((k) => !excluded.has(k));
    if (!fresh.length) {
      // keep the root-inconsistent ports in the listing
      for (const k of excluded) {
        const [dn, pn] = k.split('|');
        const d = st.devices[dn];
        const f = findIface(d, pn)!;
        result.get(dn)?.ports.push({ port: pn, role: 'Desg', state: 'BKN', cost: portCost(st, d, f, v), prio: portPrio(f, v), num: portNum(d, f), edge: false, p2p: true, inc: 'ROOT_Inc' });
      }
      break;
    }
    fresh.forEach((k) => excluded.add(k));
  }
  for (const br of result.values()) br.ports.sort((a, b) => a.num - b.num);
  return result;
}

/** Forwarding state of a logical port in a VLAN (true when STP does not run there). */
export function stpForwarding(stp: Map<string, StpBridge>, d: Device, f: Iface): boolean {
  const br = stp.get(d.name);
  if (!br) return true;
  const p = br.ports.find((x) => x.port === f.name);
  return !p || p.state === 'FWD';
}

// ---------- after every command: guards, warnings and link logs ----------

/** Snapshot of every interface's state, used to log changes after a command. */
export interface Snapshot {
  ifs: Map<string, { line: IfStatus; proto: boolean }>;
  stp: Map<number, string>;
}
export function snapshot(st: SimState): Snapshot {
  const m = new Map<string, { line: IfStatus; proto: boolean }>();
  for (const d of Object.values(st.devices)) for (const f of d.ifaces) m.set(`${d.name}|${f.name}`, { line: lineStatus(st, d, f), proto: protoUp(st, d, f) });
  return { ifs: m, stp: stpSignature(st) };
}

/** Port states per VLAN, to notice topology changes. */
function stpSignature(st: SimState): Map<number, string> {
  const vlans = new Set<number>();
  for (const d of Object.values(st.devices)) if (isSw(d)) for (const v of Object.keys(d.vlans)) if (Number(v) < 1002) vlans.add(Number(v));
  const out = new Map<number, string>();
  for (const v of vlans) {
    const parts: string[] = [];
    for (const [dn, br] of stpVlan(st, v)) for (const p of br.ports) parts.push(`${dn}|${p.port}|${p.state}`);
    out.set(v, parts.sort().join(','));
  }
  return out;
}

function guards(st: SimState, stamp: string, out: Record<string, string[]>, now: number) {
  const say = (d: Device, l: string) => (out[d.name] ??= []).push(`*${stamp}: ${l}`);
  for (const d of Object.values(st.devices)) {
    if (!isSw(d)) continue;
    for (const f of d.ifaces) {
      if (f.kind !== 'phys' || !f.switchport || !physUp(st, d, f) || !bpduGuardOn(st, d, f)) continue;
      const p = peerOf(st, d, f);
      if (!p || !isSw(p[0]) || !p[1].switchport) continue; // BPDUs come only from a switch port
      f.errDisabled = 'bpduguard';
      f.errAt = now;
      say(d, `%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port ${f.name} with BPDU Guard enabled. Disabling port.`);
      say(d, `%PM-4-ERR_DISABLE: bpduguard error detected on ${shortIf(f.name)}, putting ${shortIf(f.name)} in err-disable state`);
    }
  }
  // CDP warnings, logged once while the condition lasts
  for (const d of Object.values(st.devices)) {
    if (d.kind === 'host' || d.cdp === false) continue;
    const now = new Set<string>();
    for (const f of d.ifaces) {
      if (f.kind !== 'phys' || f.cdp === false || !physUp(st, d, f)) continue;
      const p = peerOf(st, d, f);
      if (!p || p[0].kind === 'host' || p[0].cdp === false || p[1].cdp === false) continue;
      const [pd, pf] = p;
      if (f.switchport && pf.switchport && isSw(pd)) {
        const lf = logicalOf(st, d, f);
        const lp = logicalOf(st, pd, pf);
        if (lf && lp && opMode(st, d, lf) === 'trunk' && opMode(st, pd, lp) === 'trunk' && lf.nativeVlan !== lp.nativeVlan) {
          const k = `native|${f.name}|${lf.nativeVlan}|${lp.nativeVlan}`;
          now.add(k);
          if (!d.seen?.includes(k)) say(d, `%CDP-4-NATIVE_VLAN_MISMATCH: Native VLAN mismatch discovered on ${f.name} (${lf.nativeVlan}), with ${pd.hostname} ${pf.name} (${lp.nativeVlan}).`);
        }
      }
      const dx = (x: Iface, y: Iface) => negotiate(x, y)?.duplex ?? 'full';
      if (physUp(st, d, f) && dx(f, pf) !== dx(pf, f)) {
        const k = `duplex|${f.name}|${dx(f, pf)}`;
        now.add(k);
        if (!d.seen?.includes(k)) say(d, `%CDP-4-DUPLEX_MISMATCH: duplex mismatch discovered on ${f.name} (${dx(f, pf) === 'full' ? 'not half duplex' : 'not full duplex'}), with ${pd.hostname} ${pf.name} (${dx(pf, f)} duplex).`);
      }
    }
    d.seen = [...now];
  }
}

/** Compare two snapshots: write IOS-style log lines on the devices whose interfaces changed, flush stale tables. */
export function logChanges(st: SimState, beforeSnap: Snapshot, now = Date.now()): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const stamp = timestamp(now);
  guards(st, stamp, out, now);
  hsrpUpdate(st, now);
  for (const { dev, line } of drainLogs(st)) (out[dev] ??= []).push(line);
  const afterSnap = snapshot(st);
  // A topology change (TCN) makes every switch age out its MAC entries for that VLAN.
  for (const [v, sig] of afterSnap.stp) {
    if (beforeSnap.stp.get(v) !== undefined && beforeSnap.stp.get(v) !== sig) {
      for (const d of Object.values(st.devices)) if (isSw(d)) d.mac = d.mac.filter((e) => e.vlan !== v);
    }
  }
  const before = beforeSnap.ifs;
  for (const [k, a] of afterSnap.ifs) {
    const b = before.get(k);
    if (!b) continue;
    const [dn, fn] = k.split('|');
    const d = st.devices[dn];
    const f = findIface(d, fn)!;
    const lines: string[] = [];
    if (d.kind !== 'host') {
      if (b.line !== a.line && f.kind !== 'subif') {
        const word = a.line === 'up' ? 'up' : a.line === 'administratively down' ? 'administratively down' : 'down';
        lines.push(`*${stamp}: %LINK-${a.line === 'administratively down' ? '5' : '3'}-UPDOWN: Interface ${f.name}, changed state to ${word}`);
      }
      if (b.proto !== a.proto && f.kind !== 'loop') lines.push(`*${stamp}: %LINEPROTO-5-UPDOWN: Line protocol on Interface ${f.name}, changed state to ${a.proto ? 'up' : 'down'}`);
    }
    if (!a.proto && b.proto) {
      d.mac = d.mac.filter((e) => e.port !== f.name);
      d.arp = d.arp.filter((e) => e.iface !== f.name);
      // Dynamic secure addresses are forgotten when the port goes down (static and sticky stay).
      if (f.psec) f.psec.macs = f.psec.macs.filter((m) => m.type !== 'dynamic');
    }
    if (lines.length) (out[dn] ??= []).push(...lines);
  }
  for (const [dn, lines] of Object.entries(out)) {
    const d = st.devices[dn];
    d.log.push(...lines);
    if (d.log.length > 200) d.log.splice(0, d.log.length - 200);
  }
  hsrpUpdate(st, now); // interface changes above can move the active router
  ospfUpdate(st, now);
  for (const { dev, line } of drainLogs(st)) {
    (out[dev] ??= []).push(line);
    st.devices[dev].log.push(line);
  }
  for (const [dn, lines] of Object.entries(out)) forwardSyslog(st, st.devices[dn], lines, now);
  return out;
}

/** errdisable recovery: bring ports back once the interval has passed (IOS checks every interval; we check on each command). */
export function errRecover(st: SimState, now = Date.now()) {
  for (const d of Object.values(st.devices)) {
    const er = d.errRecovery;
    if (!er?.causes.length) continue;
    const ms = (er.interval ?? 300) * 1000;
    for (const f of d.ifaces) {
      if (!f.errDisabled || f.errAt === undefined) continue;
      if (!er.causes.includes('all') && !er.causes.includes(f.errDisabled)) continue;
      if (now - f.errAt < ms) continue;
      emitLog(st, d.name, `*${timestamp(now)}: %PM-4-ERR_RECOVER: Attempting to recover from ${f.errDisabled} err-disable state on ${shortIf(f.name)}`);
      f.errDisabled = undefined;
      f.errAt = undefined;
    }
  }
}

export function timestamp(now = Date.now()) {
  const t = new Date(now);
  const mon = t.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${mon} ${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())}.${p(t.getUTCMilliseconds(), 3)}`;
}

// ---------- layer 3 view of a device ----------

export interface L3If {
  iface: Iface;
  ip: string;
  mask: string;
  mac: string;
}

/** The address a GRE tunnel uses as its outer source (from an interface name or an address). */
export function tunnelSrcIp(st: SimState, d: Device, f: Iface): string | undefined {
  if (!f.tunSrc) return undefined;
  if (isIpStr(f.tunSrc)) return f.tunSrc;
  const s = d.ifaces.find((x) => x.name === f.tunSrc);
  return s && s.ip && s.kind !== 'tunnel' && protoUp(st, d, s) ? s.ip : undefined;
}
const isIpStr = (s: string) => /^\d+\.\d+\.\d+\.\d+$/.test(s);

/** IOS brings a GRE tunnel up when it has a usable source and a route to the destination (not through itself). */
let tunnelEval = 0; // while a tunnel's state is being worked out, tunnels count as down (no route through itself)
export function tunnelUp(st: SimState, d: Device, f: Iface): boolean {
  if (tunnelEval || !f.adminUp || !f.tunDst || !tunnelSrcIp(st, d, f)) return false;
  tunnelEval++;
  try {
    return lookup(routingTable(st, d), f.tunDst).length > 0;
  } finally {
    tunnelEval--;
  }
}

export function l3Ifaces(st: SimState, d: Device, upOnly = true): L3If[] {
  const out: L3If[] = [];
  if (d.kind === 'host') {
    const f = d.ifaces[0];
    if (d.host?.ip && d.host.mask && (!upOnly || protoUp(st, d, f))) out.push({ iface: f, ip: d.host.ip, mask: d.host.mask, mac: f.mac });
    return out;
  }
  for (const f of d.ifaces) {
    if (!f.ip || !f.mask) continue;
    if ((f.kind === 'phys' || f.kind === 'po') && f.switchport) continue;
    if (upOnly && !protoUp(st, d, f)) continue;
    const mac = f.kind === 'subif' ? parentOf(d, f)!.mac : f.kind === 'svi' ? baseMac(d) : f.mac;
    out.push({ iface: f, ip: f.ip, mask: f.mask, mac });
  }
  return out;
}

export interface RouteEntry {
  code: 'C' | 'L' | 'S' | 'O';
  ospf?: 'O' | 'IA' | 'E2';
  adv?: string; // OSPF: the router that advertised it
  net: string;
  len: number;
  ad: number;
  metric: number;
  nh?: string;
  iface?: string;
  candidateDefault?: boolean;
}

/** One route as a short line, the way the packet walk shows it. */
export const routeText = (r: RouteEntry) => `${r.code}${r.ospf && r.ospf !== 'O' ? ' ' + r.ospf : ''} ${r.net}/${r.len}${r.ad || r.metric ? ` [${r.ad}/${r.metric}]` : ''}${r.nh ? ` via ${r.nh}` : ''}${r.iface ? `, ${shortIf(r.iface)}` : ''}`;

/** The routing table (connected, local, static) as IOS would install it. */
export function routingTable(st: SimState, d: Device): RouteEntry[] {
  const out: RouteEntry[] = [];
  const l3 = l3Ifaces(st, d);
  for (const x of l3) {
    const len = maskToLen(x.mask);
    out.push({ code: 'C', net: network(x.ip, x.mask), len, ad: 0, metric: 0, iface: x.iface.name });
    if (len < 32) out.push({ code: 'L', net: x.ip, len: 32, ad: 0, metric: 0, iface: x.iface.name });
  }
  const routing = d.kind === 'router' || (d.kind === 'l3switch' && d.ipRouting);
  if (!routing) return out;
  // Static routes: installed when the exit interface is up, or the next hop resolves through a connected route.
  const best = new Map<string, StaticRoute[]>();
  for (const r of d.routes) {
    const key = `${r.net}/${maskToLen(r.mask)}`;
    const ok = r.iface ? l3.some((x) => x.iface.name === r.iface) : !!r.nh && resolves(out, r.nh);
    if (!ok) continue;
    const cur = best.get(key);
    if (!cur || cur[0].ad > r.ad) best.set(key, [r]);
    else if (cur[0].ad === r.ad) cur.push(r);
  }
  // OSPF (distance 110): beaten by a static route with a lower distance, beats a floating static
  const ospfOut: RouteEntry[] = [];
  for (const r of d.ospf?.routes ?? []) {
    const key = `${r.net}/${r.len}`;
    const sr = best.get(key);
    if (sr && sr[0].ad <= 110) continue;
    best.delete(key);
    if (out.some((e) => e.code === 'C' && e.net === r.net && e.len === r.len)) continue;
    for (const h of r.nhs) ospfOut.push({ code: 'O', ospf: r.kind, adv: r.adv, net: r.net, len: r.len, ad: 110, metric: r.kind === 'E2' ? 1 : r.cost, nh: h.ip, iface: h.iface, candidateDefault: r.len === 0 });
  }
  out.push(...ospfOut);
  for (const [key, rs] of best) {
    const [net, len] = key.split('/');
    // A connected route for the same prefix always wins (AD 0).
    if (out.some((e) => e.code === 'C' && e.net === net && e.len === Number(len))) continue;
    for (const r of rs) out.push({ code: 'S', net, len: Number(len), ad: r.ad, metric: 0, nh: r.nh, iface: r.iface, candidateDefault: len === '0' });
  }
  return out;
}

function resolves(table: RouteEntry[], ip: string) {
  return table.some((e) => e.code === 'C' && sameNet(ip, e.net, lenMask(e.len)));
}
const lenMask = (len: number) => (len === 0 ? '0.0.0.0' : [24, 16, 8, 0].map((s) => ((0xffffffff << (32 - len)) >>> s) & 255).join('.'));

export function lookup(table: RouteEntry[], dst: string): RouteEntry[] {
  let bestLen = -1;
  let hits: RouteEntry[] = [];
  for (const e of table) {
    if (e.code === 'L' && e.net !== dst) continue;
    if (!sameNet(dst, e.net, lenMask(e.len))) continue;
    if (e.len > bestLen) {
      bestLen = e.len;
      hits = [e];
    } else if (e.len === bestLen) hits.push(e);
  }
  const minAd = Math.min(...hits.map((h) => h.ad));
  return hits.filter((h) => h.ad === minAd);
}

// ---------- IPv6: layer 3 view and routing table ----------

export interface L36If {
  iface: Iface;
  mac: string;
  ll: bigint;
  addrs: { a: bigint; len: number }[];
}

/** Is IPv6 on for this interface (an address, ipv6 enable, or autoconfig)? */
export const v6On = (f: Iface) => !!f.v6 && (!!f.v6.enable || f.v6.addrs.length > 0 || !!f.v6.auto || !!f.v6.ll);
export const isRouting6 = (d: Device) => (d.kind === 'router' || d.kind === 'l3switch') && !!d.v6Routing;

export function l3Ifaces6(st: SimState, d: Device, upOnly = true): L36If[] {
  if (d.kind === 'host') {
    const f = d.ifaces[0];
    if (upOnly && !protoUp(st, d, f)) return [];
    const h = d.host ?? {};
    const a = h.ip6 ? parse6(h.ip6) : undefined;
    return [{ iface: f, mac: f.mac, ll: linkLocalOf(f.mac), addrs: a !== undefined ? [{ a, len: h.len6 ?? 64 }] : [] }];
  }
  const out: L36If[] = [];
  for (const f of d.ifaces) {
    if (!v6On(f)) continue;
    if ((f.kind === 'phys' || f.kind === 'po') && f.switchport) continue;
    if (upOnly && !protoUp(st, d, f)) continue;
    const mac = f.kind === 'subif' ? parentOf(d, f)!.mac : f.kind === 'svi' ? baseMac(d) : f.mac;
    const v = f.v6!;
    const addrs = v.addrs.map((x) => ({ a: x.eui ? withEui(parse6(x.a)!, mac) : parse6(x.a)!, len: x.len }));
    if (v.learned) addrs.push({ a: parse6(v.learned.a)!, len: v.learned.len });
    out.push({ iface: f, mac, ll: v.ll ? parse6(v.ll)! : linkLocalOf(mac), addrs });
  }
  return out;
}

export interface Route6 {
  code: 'C' | 'L' | 'S' | 'ND' | 'NDp' | 'O';
  ospf?: 'O' | 'IA' | 'E2';
  metric?: number;
  net: bigint;
  len: number;
  ad: number;
  nh?: bigint;
  iface?: string;
}

export function routingTable6(st: SimState, d: Device): Route6[] {
  const out: Route6[] = [];
  const l3 = l3Ifaces6(st, d);
  for (const x of l3) {
    for (const a of x.addrs) {
      const n = net6(a.a, a.len);
      if (!out.some((e) => e.code === 'C' && e.net === n && e.len === a.len)) out.push({ code: 'C', net: n, len: a.len, ad: 0, iface: x.iface.name });
      out.push({ code: 'L', net: a.a, len: 128, ad: 0, iface: x.iface.name });
    }
  }
  const best = new Map<string, Route6[]>();
  for (const r of d.routes6 ?? []) {
    const nh = r.nh ? parse6(r.nh) : undefined;
    let ok: boolean;
    if (r.iface) ok = l3.some((x) => x.iface.name === r.iface);
    else ok = nh !== undefined && !isLinkLocal(nh) && out.some((e) => e.code === 'C' && inPrefix6(nh, e.net, e.len));
    if (!ok) continue;
    const key = `${parse6(r.net)}/${r.len}`;
    const e: Route6 = { code: 'S', net: parse6(r.net)!, len: r.len, ad: r.ad, nh, iface: r.iface };
    const cur = best.get(key);
    if (!cur || cur[0].ad > r.ad) best.set(key, [e]);
    else if (cur[0].ad === r.ad) cur.push(e);
  }
  for (const x of l3) {
    const v = x.iface.v6;
    if (v?.learned && v.autoDefault) {
      const e: Route6 = { code: 'ND', net: 0n, len: 0, ad: 2, nh: parse6(v.learned.gw), iface: x.iface.name };
      const cur = best.get('0/0');
      if (!cur || cur[0].ad > 2) best.set('0/0', [e]);
    }
  }
  for (const r of d.ospf6?.routes ?? []) {
    if (!isRouting6(d)) break;
    const key = `${parse6(r.net)}/${r.len}`;
    const es: Route6[] = r.nhs.map((h) => ({ code: 'O', ospf: r.kind, metric: r.kind === 'E2' ? 1 : r.cost, net: parse6(r.net)!, len: r.len, ad: 110, nh: parse6(h.ip), iface: h.iface }));
    const cur = best.get(key);
    if (!cur || cur[0].ad > 110) best.set(key, es);
  }
  for (const rs of best.values()) {
    if (out.some((e) => e.code === 'C' && e.net === rs[0].net && e.len === rs[0].len)) continue;
    out.push(...rs);
  }
  return out;
}

export function lookup6(table: Route6[], dst: bigint): Route6[] {
  let bestLen = -1;
  let hits: Route6[] = [];
  for (const e of table) {
    if (e.code === 'L' && e.net !== dst) continue;
    if (!inPrefix6(dst, e.net, e.len)) continue;
    if (e.len > bestLen) [bestLen, hits] = [e.len, [e]];
    else if (e.len === bestLen) hits.push(e);
  }
  const minAd = Math.min(...hits.map((h) => h.ad));
  return hits.filter((h) => h.ad === minAd);
}

// ---------- packets ----------

export interface Arp { op: 'req' | 'rep'; sip: string; smac: string; tip: string; tmac: string }
type IcmpType = 'echo' | 'echo-reply' | 'unreach' | 'ttl-exceeded';
export interface Dhcp {
  op: 'discover' | 'offer' | 'request' | 'ack' | 'nak';
  xid: number;
  chaddr: string;
  yiaddr?: string;
  giaddr: string;
  server?: string;
  mask?: string;
  gw?: string;
  dns?: string;
  opt82?: boolean;
}
export interface Pkt {
  src: string;
  dst: string;
  ttl: number;
  proto: 'icmp' | 'tcp' | 'udp' | 'gre';
  id: number;
  icmp?: { type: IcmpType; code?: number };
  l4?: { sport: number; dport: number; flags?: 'S' | 'SA' | 'R' | 'A' };
  dhcp?: Dhcp;
  gre?: { inner?: Pkt; ospf?: OspfHello }; // GRE (IP protocol 47): the packet or OSPF hello carried in the tunnel
  dns?: { q: string; a?: string }; // a DNS query (UDP 53) and, in the reply, the answer ('' = no such name)
  app?: 'req' | 'rep'; // a request to a UDP service (TFTP 69, RADIUS 1812) and its answer
}
export interface Pkt6 {
  src: string;
  dst: string;
  hop: number;
  proto: 'icmp' | 'tcp';
  id: number;
  icmp?: { type: IcmpType | 'ns' | 'na' | 'rs' | 'ra'; code?: number };
  nd?: { target?: string; mac?: string; prefixes?: { a: string; len: number }[]; rogue?: boolean };
  oif?: string; // output interface for a link-local destination
}
export interface OspfHello { dev: string; iface: string; rid: string; ip: string; mask: string; area: string; hello: number; dead: number; prio: number; type: string; v6?: boolean }
export interface Frame { src: string; dst: string; vlan?: number; arp?: Arp; ip?: Pkt; ip6?: Pkt6; ospf?: OspfHello }
interface Delivery { dev: string; iface: string; frame: Frame; hop?: number }

export interface PingEvent { dev: string; id: number; type: IcmpType | 'syn-ack' | 'rst' | 'dhcp' | 'ra' | 'dns' | 'udp'; from: string; ttl: number; code?: number; dhcp?: Dhcp; dns?: { q: string; a?: string }; ra?: { prefixes: { a: string; len: number }[]; iface: string; rogue?: boolean } }

const isRouting = (d: Device) => d.kind === 'router' || (d.kind === 'l3switch' && d.ipRouting);
export const isServerMsg = (op: Dhcp['op']) => op === 'offer' || op === 'ack' || op === 'nak';

/** Log lines produced while packets flow (port security, DAI, snooping); logChanges picks them up. */
const pendingLogs = new WeakMap<SimState, { dev: string; line: string }[]>();
export function emitLog(st: SimState, dev: string, line: string) {
  const l = pendingLogs.get(st) ?? [];
  l.push({ dev, line });
  pendingLogs.set(st, l);
}
export function drainLogs(st: SimState) {
  const l = pendingLogs.get(st) ?? [];
  pendingLogs.delete(st);
  return l;
}

const unreachRate = new WeakMap<Device, { now: number; n: number }>();

/** One run of the data plane. Events go in a queue and are processed until quiet (bounded, in case of loops). */
export class DataPlane {
  queue: Delivery[] = [];
  events: PingEvent[] = [];
  pending: { dev: string; nh: string; pkt: Pkt; out: string }[] = [];
  pending6: { dev: string; nh: string; pkt: Pkt6; out: string }[] = [];
  hellos: { dev: string; iface: string; h: OspfHello }[] = [];
  steps = 0;
  storm = false;
  /** Set for a packet walk: every decision below is written down step by step. */
  rec?: Recorder;
  constructor(private st: SimState, private now = Date.now()) {}

  private t(d: Device | string, text: string) {
    this.rec?.note(typeof d === 'string' ? d : d.name, text);
  }
  private drop(d: Device | string, text: string, how: 'dropped' | 'ignored' | 'delivered' = 'dropped'): void {
    this.rec?.finish(typeof d === 'string' ? d : d.name, how, text);
  }
  /** Explain an access list's verdict: the first matching line, or the implicit deny. */
  private aclNote(d: Device, name: string, dir: 'in' | 'out', ifName: string, p: Pkt, ok: boolean) {
    if (!this.rec) return;
    const acl = d.acls?.[name];
    const where = `${dir === 'in' ? 'Inbound' : 'Outbound'} ACL ${name} on ${shortIf(ifName)}`;
    if (!acl) return this.t(d, `${where} is applied but not defined, so it permits everything.`);
    const e = aclMatch(acl, this.view(p));
    if (e) {
      this.rec.decide(d.name, `ACL ${name}`, fmtAce(acl, e).trim());
      this.rec.update(d.name, `ACL ${name}`, fmtAce(acl, e).trim(), 'hit');
      this.t(d, `${where}: the first line that matches is "${fmtAce(acl, e).trim()}", so it ${ok ? 'permits' : 'denies'} the packet.`);
    } else this.t(d, `${where}: no line matches, so the implicit "deny any" at the end drops the packet.`);
  }

  run() {
    while (this.queue.length) {
      if (++this.steps > 20000) {
        this.storm = true;
        this.queue = [];
        break;
      }
      const x = this.queue.shift()!;
      const d = this.st.devices[x.dev];
      const f = d && findIface(d, x.iface);
      this.rec?.begin(x.dev, shortIf(x.iface), x.hop);
      if (!d || !f || !protoUp(this.st, d, f)) {
        this.drop(x.dev, `${x.dev}'s ${shortIf(x.iface)} is down (line protocol down), so the frame is lost there.`);
        continue;
      }
      this.receive(d, f, x.frame);
    }
  }

  // --- wire ---
  private stpCache = new Map<number, Map<string, StpBridge>>();
  private fwd(d: Device, p: Iface, vlan: number) {
    let m = this.stpCache.get(vlan);
    if (!m) this.stpCache.set(vlan, (m = stpVlan(this.st, vlan)));
    return stpForwarding(m, d, p);
  }

  private wire(d: Device, f: Iface, frame: Frame) {
    if (d.kind === 'host') capture(d, frame, this.now);
    const p = physUp(this.st, d, f) ? peerOf(this.st, d, f) : undefined;
    const hop = this.rec?.send(d.name, shortIf(f.name), frame, p ? [p[0].name, shortIf(p[1].name)] : undefined);
    if (p) this.queue.push({ dev: p[0].name, iface: p[1].name, frame, hop });
  }

  private log(d: Device, line: string) {
    emitLog(this.st, d.name, `*${timestamp(this.now)}: ${line}`);
  }

  private receive(d: Device, f: Iface, frame: Frame) {
    if (f.kind === 'phys' && f.switchport) {
      const l = logicalOf(this.st, d, f);
      return l && this.switchIngress(d, l, frame, f);
    }
    if (f.kind === 'nic') {
      if (frame.vlan !== undefined) return;
      capture(d, frame, this.now);
      if (frame.ip6) return this.at6(d, f, frame);
      return this.hostReceive(d, f, frame);
    }
    // Routed port: untagged to the main interface (or the native subinterface), tagged to the matching subinterface.
    const has = (x: Iface) => (frame.ip6 || frame.ospf?.v6 ? v6On(x) : !!x.ip);
    let target: Iface | undefined;
    if (frame.vlan === undefined) {
      target = has(f) ? f : d.ifaces.find((s) => s.kind === 'subif' && s.name.startsWith(f.name + '.') && s.dot1q?.native);
    } else {
      target = d.ifaces.find((s) => s.kind === 'subif' && s.name.startsWith(f.name + '.') && s.dot1q?.vlan === frame.vlan && !s.dot1q?.native);
    }
    if (frame.ip6) return target && this.at6(d, target, { ...frame, vlan: undefined });
    if (frame.ospf) return target && (frame.ospf.v6 ? v6On(target) : target.ip) && protoUp(this.st, d, target) && this.ospfRx(d, target, frame.ospf);
    if (!target || !target.ip || !protoUp(this.st, d, target))
      return this.drop(d, frame.vlan !== undefined ? `${d.name} drops it: no subinterface on ${shortIf(f.name)} is set for VLAN ${frame.vlan} (encapsulation dot1Q ${frame.vlan}).` : target && !target.ip ? `${d.name} drops it: ${shortIf(target.name)} has no IP address.` : `${d.name} drops it: no layer 3 interface is up on ${shortIf(f.name)} for untagged frames.`);
    this.l3Receive(d, { iface: target, ip: target.ip, mask: target.mask!, mac: f.mac }, { ...frame, vlan: undefined });
  }

  // --- layer 2 switching (on logical ports: a bundled EtherChannel is one port) ---
  private switchIngress(d: Device, port: Iface, frame: Frame, phys: Iface) {
    let vlan: number;
    const P = shortIf(port.name);
    if (spanDst(d, phys) || spanDst(d, port)) return this.drop(d, `${d.name} drops it: ${P} is a SPAN destination port, and a monitoring port does not take traffic in.`);
    if (opMode(this.st, d, port) === 'access') {
      if (frame.vlan !== undefined) return this.drop(d, `${d.name} drops it: a frame tagged for VLAN ${frame.vlan} arrived on access port ${P}.`); // tagged frames are dropped on access ports
      vlan = port.accessVlan;
      this.t(d, `${d.name} receives it on access port ${P}, so the frame belongs to VLAN ${vlan}.`);
    } else {
      vlan = frame.vlan ?? port.nativeVlan;
      this.t(d, frame.vlan !== undefined ? `${d.name} receives it on trunk ${P} with an 802.1Q tag for VLAN ${vlan}.` : `${d.name} receives it untagged on trunk ${P}, so it belongs to the native VLAN ${vlan}.`);
    }
    if (!carries(this.st, d, port, vlan))
      return this.drop(d, !vlanExists(d, vlan) ? `${d.name} drops it: VLAN ${vlan} does not exist on ${d.name}.` : opMode(this.st, d, port) === 'trunk' ? `${d.name} drops it: VLAN ${vlan} is not in the allowed list of trunk ${P}.` : `${d.name} drops it: ${P} does not carry VLAN ${vlan}.`);
    this.span(d, phys, port, vlan, frame, 'rx');
    if (!this.fwd(d, port, vlan)) return this.drop(d, `${d.name} drops it: spanning tree has ${P} blocking for VLAN ${vlan}, so frames coming in there are discarded.`);
    if (frame.ip6?.icmp?.type === 'ra' && raGuarded(d, phys, port)) return this.drop(d, `${d.name} drops it: RA guard on ${P} (device-role host) does not let router advertisements in from this port.`);
    if (!this.portSecurity(d, port, frame.src, vlan)) return this.drop(d, `${d.name} drops it: port security on ${P} does not allow source MAC ${frame.src} (violation mode ${port.psec?.violation ?? 'shutdown'}${port.errDisabled ? ', the port is now err-disabled' : ''}).`);
    if (!this.snoop(d, port, vlan, frame)) return this.drop(d, `${d.name} drops it: DHCP snooping does not trust ${P}, and only trusted ports may send DHCP server messages.`);
    if (frame.arp && !this.dai(d, port, vlan, frame.arp)) return this.drop(d, `${d.name} drops it: Dynamic ARP Inspection found no DHCP snooping binding for ${frame.arp.sip} at ${frame.arp.smac}.`);
    void phys;
    if (this.rec && frame.src !== BCAST && !port.psec?.on) {
      const known = d.mac.find((e) => e.vlan === vlan && e.mac === frame.src && this.now - e.at < MAC_AGE_MS);
      if (!known || known.port !== port.name) {
        this.rec.update(d.name, 'MAC table', `VLAN ${vlan}  ${frame.src}  ${P}`);
        this.t(d, `It learns the source MAC ${frame.src} on ${P}.`);
      }
    }
    if (frame.src !== BCAST && !port.psec?.on) {
      d.mac = d.mac.filter((e) => !(e.vlan === vlan && e.mac === frame.src));
      d.mac.push({ vlan, mac: frame.src, port: port.name, at: this.now });
    }
    this.switchForward(d, vlan, { ...frame, vlan: undefined }, port.name);
  }

  /** Port security: true when the frame may enter. */
  private portSecurity(d: Device, port: Iface, mac: string, vlan: number): boolean {
    const ps = port.psec;
    if (!ps?.on || port.kind !== 'phys') return true;
    ps.last = `${mac}:${vlan}`;
    if (ps.macs.some((m) => m.mac === mac)) return true;
    if (ps.macs.length < ps.max) {
      ps.macs.push({ mac, vlan, type: ps.sticky ? 'sticky' : 'dynamic' });
      return true;
    }
    ps.count++;
    if (ps.violation === 'protect') return false;
    this.log(d, `%PORT_SECURITY-2-PSECURE_VIOLATION: Security violation occurred, caused by MAC address ${mac} on port ${port.name}.`);
    if (ps.violation === 'shutdown') {
      port.errDisabled = 'psecure-violation';
      port.errAt = this.now;
      this.log(d, `%PM-4-ERR_DISABLE: psecure-violation error detected on ${shortIf(port.name)}, putting ${shortIf(port.name)} in err-disable state`);
    }
    return false;
  }

  /** DHCP snooping: drop server messages from untrusted ports, add option 82, build the binding table. */
  private snoop(d: Device, port: Iface, vlan: number, frame: Frame): boolean {
    const sn = d.snoop;
    const dh = frame.ip?.dhcp;
    if (!sn?.on || !sn.vlans.includes(vlan) || !dh) return true;
    if (isServerMsg(dh.op)) {
      if (!port.snoopTrust) {
        this.log(d, `%DHCP_SNOOPING-5-DHCP_SNOOPING_UNTRUSTED_PORT: DHCP_SNOOPING drop message on untrusted port, message type: DHCP${dh.op.toUpperCase()}, MAC sa: ${frame.src}`);
        return false;
      }
      if (dh.op === 'ack' && dh.yiaddr) {
        const where = d.mac.find((e) => e.vlan === vlan && e.mac === dh.chaddr)?.port ?? d.ifaces.find((f) => f.psec?.macs.some((m) => m.mac === dh.chaddr))?.name;
        sn.bindings = sn.bindings.filter((b) => b.mac !== dh.chaddr);
        if (where) sn.bindings.push({ mac: dh.chaddr, ip: dh.yiaddr, vlan, port: where, at: this.now });
      }
      return true;
    }
    if (!port.snoopTrust) {
      if (dh.chaddr !== frame.src) return false; // MAC address verification
      if (!sn.noOpt82 && !dh.opt82) frame.ip = { ...frame.ip!, dhcp: { ...dh, opt82: true } };
    }
    return true;
  }

  /** Dynamic ARP inspection: ARP from untrusted ports must match a DHCP snooping binding. */
  private dai(d: Device, port: Iface, vlan: number, a: Arp): boolean {
    if (!d.dai?.vlans.includes(vlan) || port.daiTrust) return true;
    const ok = (d.snoop?.bindings ?? []).some((b) => b.vlan === vlan && b.mac === a.smac && b.ip === a.sip);
    if (ok) {
      const fw = (d.dai.fwd ??= {});
      fw[String(vlan)] = (fw[String(vlan)] ?? 0) + 1;
      return true;
    }
    d.dai.drops[String(vlan)] = (d.dai.drops[String(vlan)] ?? 0) + 1;
    const t = new Date(this.now);
    const hhmmss = t.toISOString().slice(11, 19);
    this.log(d, `%SW_DAI-4-DHCP_SNOOPING_DENY: 1 Invalid ARPs (${a.op === 'req' ? 'Req' : 'Res'}) on ${shortIf(port.name)}, vlan ${vlan}.([${a.smac}/${a.sip}/${a.tmac}/${a.tip}/${hhmmss} UTC ${t.toUTCString().slice(0, 16).replace(',', '')}])`);
    return false;
  }

  private switchForward(d: Device, vlan: number, frame: Frame, from: string) {
    const svi = findIface(d, `Vlan${vlan}`);
    const sviUp = svi && svi.ip && protoUp(this.st, d, svi);
    const toSvi = () => sviUp && this.l3Receive(d, { iface: svi!, ip: svi!.ip!, mask: svi!.mask!, mac: baseMac(d) }, frame);
    if (frame.ospf && svi && from !== svi.name && protoUp(this.st, d, svi) && (frame.ospf.v6 ? v6On(svi) : svi.ip)) this.ospfRx(d, svi, frame.ospf);
    if (frame.ip6 && svi && from !== svi.name && (isMcastMac(frame.dst) || frame.dst === baseMac(d))) {
      this.at6(d, svi, frame);
      if (frame.dst === baseMac(d)) return;
    }
    if (frame.dst === BCAST) {
      this.t(d, `The destination MAC is broadcast (ffff.ffff.ffff), so ${d.name} floods it out every other port in VLAN ${vlan}${sviUp && from !== svi?.name ? `, and its own interface Vlan${vlan} gets a copy too` : ''}.`);
      if (from !== svi?.name) toSvi();
      return this.flood(d, vlan, frame, from);
    }
    if (frame.dst === baseMac(d) && from !== svi?.name) {
      this.t(d, `The frame is addressed to ${d.name}'s own MAC, so it goes up to its interface Vlan${vlan}.`);
      return toSvi();
    }
    const secure = d.ifaces.find((f) => f.psec?.on && f.psec.macs.some((m) => m.mac === frame.dst && m.vlan === vlan));
    const e = secure ? { port: secure.name } : d.mac.find((m) => m.vlan === vlan && m.mac === frame.dst && this.now - m.at < MAC_AGE_MS);
    if (e) {
      if (e.port === from) return this.drop(d, `${d.name}'s MAC table says ${frame.dst} is on ${shortIf(e.port)}, the port the frame came in on, so it filters (drops) it.`);
      const p = findIface(d, e.port);
      if (p && carries(this.st, d, p, vlan) && this.fwd(d, p, vlan)) {
        this.rec?.decide(d.name, 'MAC table', `VLAN ${vlan}  ${frame.dst}  ${shortIf(e.port)}`);
        this.rec?.update(d.name, 'MAC table', `VLAN ${vlan}  ${frame.dst}  ${shortIf(e.port)}`, 'hit');
        this.t(d, `${d.name} finds ${frame.dst} in its MAC table on ${shortIf(e.port)}, so it forwards the frame out that port only.`);
        return this.egress(d, p, vlan, frame);
      }
    }
    this.t(d, `${d.name} has no MAC table entry for ${frame.dst} in VLAN ${vlan} (unknown unicast), so it floods the frame out every other port in the VLAN.`);
    this.flood(d, vlan, frame, from);
  }

  private flood(d: Device, vlan: number, frame: Frame, from: string) {
    let n = 0;
    for (const p of l2Ports(this.st, d))
      if (p.name !== from && !spanDst(d, p) && carries(this.st, d, p, vlan) && this.fwd(d, p, vlan)) {
        n++;
        this.egress(d, p, vlan, frame);
      }
    const svi = findIface(d, `Vlan${vlan}`);
    if (!n && !(svi?.ip && protoUp(this.st, d, svi) && from !== svi.name && frame.dst === BCAST))
      this.drop(d, `But no other port of ${d.name} is up, forwarding and carrying VLAN ${vlan}, so the frame goes nowhere. (Is the uplink a trunk? Is VLAN ${vlan} allowed on it?)`);
  }

  private egress(d: Device, p: Iface, vlan: number, frame: Frame) {
    this.span(d, p, p, vlan, frame, 'tx');
    const trunk = opMode(this.st, d, p) === 'trunk';
    const tagged = trunk && vlan !== p.nativeVlan;
    const out = { ...frame, vlan: tagged ? vlan : undefined };
    if (trunk) this.t(d, tagged ? `Out trunk ${shortIf(p.name)} it adds an 802.1Q tag for VLAN ${vlan}.` : `Out trunk ${shortIf(p.name)} VLAN ${vlan} is the native VLAN, so the frame leaves untagged.`);
    if (p.kind === 'po') this.t(d, `${shortIf(p.name)} is an EtherChannel: a hash of the source and destination MACs picks one member link.`);
    if (p.kind === 'po') {
      // Load-balance per source/destination MAC pair, like the default src-dst hashing.
      const ms = members(this.st, d, p);
      if (!ms.length) return;
      let h = 0;
      for (const ch of frame.src + frame.dst) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      return this.wire(d, ms[h % ms.length], out);
    }
    this.wire(d, p, out);
  }

  /** SPAN: copy a frame seen on a monitored port (or VLAN) to the session's destination port. */
  private span(d: Device, phys: Iface, port: Iface, vlan: number, frame: Frame, dir: 'rx' | 'tx') {
    for (const s of Object.values(d.span ?? {})) {
      if (!s.dst) continue;
      const hit =
        s.src.some((x) => (x.iface === phys.name || x.iface === port.name) && (x.dir === 'both' || x.dir === dir)) ||
        (dir === 'rx' && s.vlans.some((x) => x.vlan === vlan && x.dir !== 'tx')) ||
        (dir === 'tx' && s.vlans.some((x) => x.vlan === vlan && x.dir !== 'rx'));
      if (!hit) continue;
      const out = findIface(d, s.dst);
      if (!out || out.name === phys.name || !physUp(this.st, d, out)) continue;
      const peer = peerOf(this.st, d, out);
      if (peer && peer[0].kind === 'host') capture(peer[0], { ...frame, vlan: undefined }, this.now);
      this.t(d, `${shortIf(port.name)} is a SPAN source (${dir}), so ${d.name} also sends a copy of the frame out ${shortIf(out.name)} to ${peer?.[0].name ?? 'the monitor port'}.`);
    }
  }

  // --- end hosts ---
  private hostReceive(d: Device, f: Iface, frame: Frame) {
    const h = d.host ?? {};
    const dh = frame.ip?.dhcp;
    if (dh && isServerMsg(dh.op) && dh.chaddr === f.mac) {
      this.events.push({ dev: d.name, id: dh.xid, type: 'dhcp', from: frame.ip!.src, ttl: frame.ip!.ttl, dhcp: dh });
      return;
    }
    if (!h.ip) return;
    this.l3Receive(d, { iface: f, ip: h.ip, mask: h.mask ?? '255.255.255.255', mac: f.mac }, frame);
  }

  /** A DHCP client message (broadcast from a host with no address yet). */
  dhcpClient(d: Device, dh: Dhcp) {
    const f = d.ifaces[0];
    this.wire(d, f, { src: f.mac, dst: BCAST, ip: { src: '0.0.0.0', dst: '255.255.255.255', ttl: 128, proto: 'udp', id: dh.xid, l4: { sport: 68, dport: 67 }, dhcp: dh } });
  }

  // --- layer 3 ---
  private ownIps(d: Device) {
    return l3Ifaces(this.st, d).map((x) => x.ip);
  }

  private learnArp(d: Device, ip: string, mac: string, iface: string) {
    d.arp = d.arp.filter((e) => e.ip !== ip);
    d.arp.push({ ip, mac, iface, at: this.now });
    // Release packets that were waiting for this address (hosts queue the first packet; IOS drops it).
    const ready = this.pending.filter((p) => p.dev === d.name && p.nh === ip);
    this.pending = this.pending.filter((p) => !(p.dev === d.name && p.nh === ip));
    if (ready.length) this.t(d, `Now it sends the packet it was holding while it waited for ${ip}'s MAC.`);
    for (const p of ready) this.l3Send(d, findIface(d, p.out)!, { src: this.l3Mac(d, findIface(d, p.out)!), dst: mac, ip: p.pkt });
  }

  private l3Mac(d: Device, f: Iface) {
    return f.kind === 'subif' ? parentOf(d, f)!.mac : f.kind === 'svi' ? baseMac(d) : f.mac;
  }

  private view(p: Pkt) {
    return {
      src: p.src, dst: p.dst, proto: p.proto,
      icmpType: p.icmp ? ({ echo: 'echo', 'echo-reply': 'echo-reply', unreach: 'unreachable', 'ttl-exceeded': 'time-exceeded' } as const)[p.icmp.type] : undefined,
      sport: p.l4?.sport, dport: p.l4?.dport, ackOrRst: p.l4?.flags === 'SA' || p.l4?.flags === 'R' || p.l4?.flags === 'A',
    };
  }

  private unreach(d: Device, from: string, pkt: Pkt, code: number) {
    if (pkt.icmp && pkt.icmp.type !== 'echo') return; // never answer an ICMP error with another
    // IOS rate-limits unreachables (one per 500 ms), which is why a blocked ping shows U.U.U
    const r = unreachRate.get(d);
    if (r && r.now === this.now) {
      r.n++;
      if (r.n % 2 === 1) return this.drop(d, `IOS rate-limits ICMP unreachables, so this time no error goes back to ${pkt.src}.`);
    } else unreachRate.set(d, { now: this.now, n: 0 });
    this.t(d, `${d.name} sends an ICMP destination unreachable (${code === 13 ? 'code 13, administratively prohibited' : code === 3 ? 'code 3, port unreachable' : `code ${code}, network unreachable`}) back to ${pkt.src}.`);
    this.sendIp(d, { src: from, dst: pkt.src, ttl: 255, proto: 'icmp', id: pkt.id, icmp: { type: 'unreach', code } });
  }

  private l3Receive(d: Device, me: L3If, frame: Frame) {
    const vips = d.kind === 'host' ? [] : activeVips(d, me.iface);
    if (frame.dst !== BCAST && frame.dst !== me.mac && !vips.some((v) => v.mac === frame.dst))
      return this.drop(d, `${d.name} ignores it: the destination MAC ${frame.dst} is not its own (${me.mac}).`, 'ignored');
    if (!me.ip) return this.drop(d, `${d.name} has no IP address on ${shortIf(me.iface.name)}, so it cannot use the packet.`);
    if (frame.arp) {
      const a = frame.arp;
      const vip = vips.find((v) => v.ip === a.tip);
      if (vip) {
        // HSRP: the active router answers for the virtual IP with the virtual MAC
        if (this.rec) {
          this.rec.update(d.name, 'ARP cache', `${a.sip}  ${a.smac}  ${shortIf(me.iface.name)}`);
          this.t(d, a.op === 'req' ? `${a.tip} is the HSRP virtual IP and ${d.name} is the active router, so it answers the ARP request with the virtual MAC ${vip.mac}.` : `${d.name} learns ${a.sip} is at ${a.smac}.`);
        }
        this.learnArp(d, a.sip, a.smac, me.iface.name);
        if (a.op === 'req') this.l3Send(d, me.iface, { src: vip.mac, dst: a.smac, arp: { op: 'rep', sip: vip.ip, smac: vip.mac, tip: a.sip, tmac: a.smac } });
        return;
      }
      if (a.tip !== me.ip) return this.drop(d, `The ARP ${a.op === 'req' ? 'request asks for' : 'reply is for'} ${a.tip}, not ${d.name}'s address ${me.ip}, so ${d.name} ignores it.`, 'ignored');
      if (this.rec) {
        this.rec.update(d.name, 'ARP cache', `${a.sip}  ${a.smac}  ${shortIf(me.iface.name)}`);
        if (a.op === 'req') this.t(d, `The ARP request asks for ${me.ip}, ${d.name}'s own address. It saves ${a.sip} at ${a.smac} in its ARP cache and answers with a unicast ARP reply.`);
        else this.drop(d, `ARP reply: ${d.name} learns that ${a.sip} is at ${a.smac} and saves it in its ARP cache.`, 'delivered');
      }
      this.learnArp(d, a.sip, a.smac, me.iface.name);
      if (a.op === 'req') this.l3Send(d, me.iface, { src: me.mac, dst: a.smac, arp: { op: 'rep', sip: me.ip, smac: me.mac, tip: a.sip, tmac: a.smac } });
      return;
    }
    let pkt = frame.ip;
    if (!pkt) return;
    // Inbound access list (applies to everything entering the interface)
    if (d.kind !== 'host' && me.iface.aclIn && !(pkt.dhcp && pkt.dst === '255.255.255.255' && false)) {
      const ok = aclCheck(d.acls?.[me.iface.aclIn], this.view(pkt));
      this.aclNote(d, me.iface.aclIn, 'in', me.iface.name, pkt, ok);
      if (!ok) return this.unreach(d, me.ip, pkt, 13);
    }
    if (pkt.dhcp) return this.dhcpAtL3(d, me, pkt);
    if (pkt.dst === '255.255.255.255') return;
    // NAT outside to inside happens before routing
    if (me.iface.natSide === 'outside' && d.nat) {
      const before = pkt.dst;
      pkt = natIn(d, pkt);
      if (pkt.dst !== before) {
        this.rec?.update(d.name, 'NAT table', `inside local ${pkt.dst} = inside global ${before}`, 'hit');
        this.t(d, `NAT, outside to inside: the NAT table maps ${before} back to ${pkt.dst}, so the destination IP changes before routing.`);
      }
    }
    if (this.ownIps(d).includes(pkt.dst) || vips.some((v) => v.ip === pkt!.dst) || (d.kind === 'host' && pkt.dst === d.host?.ip)) {
      this.t(d, `The destination IP ${pkt.dst} is ${d.name}'s own address, so the packet is for ${d.name}.`);
      return this.local(d, pkt);
    }
    if (!isRouting(d)) return this.drop(d, `The destination IP ${pkt.dst} is not ${d.name}'s, and ${d.name} does not route, so it drops the packet.`);
    if (pkt.ttl <= 1) {
      this.t(d, `The TTL is ${pkt.ttl} and would reach 0 here, so ${d.name} drops the packet and sends ICMP Time Exceeded back to ${pkt.src}.`);
      if (pkt.icmp?.type === 'echo' || pkt.proto !== 'icmp') this.sendIp(d, { src: me.ip, dst: pkt.src, ttl: 255, proto: 'icmp', id: pkt.id, icmp: { type: 'ttl-exceeded' } });
      return;
    }
    this.t(d, `The packet is not for ${d.name}, so ${d.name} tries to route it: the TTL goes from ${pkt.ttl} to ${pkt.ttl - 1}.`);
    const ok = this.sendIp(d, { ...pkt, ttl: pkt.ttl - 1 }, me);
    if (ok === 'no-route') this.unreach(d, me.ip, pkt, 0);
    if (ok === 'denied') this.unreach(d, me.ip, pkt, 13);
  }

  /** Wrap a packet (or an OSPF hello) in GRE and route the outer packet toward the tunnel destination. */
  greSend(d: Device, t: Iface, gre: NonNullable<Pkt['gre']>, id: number): 'sent' | 'no-route' | 'arp' | 'denied' {
    const src = tunnelSrcIp(this.st, d, t);
    if (!src || !t.tunDst) return 'no-route';
    if ((this.greDepth = (this.greDepth ?? 0) + 1) > 4) return 'no-route'; // recursive routing through the tunnel itself
    try {
      return this.sendIp(d, { src, dst: t.tunDst, ttl: 255, proto: 'gre', id, gre });
    } finally {
      this.greDepth--;
    }
  }
  private greDepth?: number;

  /** GRE arriving at a tunnel endpoint: find the matching tunnel and hand the inner packet in on it. */
  private greIn(d: Device, pkt: Pkt): void {
    const t = d.ifaces.find((f) => f.kind === 'tunnel' && f.tunDst === pkt.src && tunnelSrcIp(this.st, d, f) === pkt.dst && protoUp(this.st, d, f));
    if (!t || !t.ip || !t.mask) return this.drop(d, `GRE from ${pkt.src} reaches ${d.name}, but no tunnel here has destination ${pkt.src} and source ${pkt.dst}, so it is dropped.`);
    const me: L3If = { iface: t, ip: t.ip, mask: t.mask, mac: '0000.0000.0000' };
    if (pkt.gre?.ospf) return this.ospfRx(d, t, pkt.gre.ospf);
    const inner = pkt.gre?.inner;
    if (!inner) return;
    this.t(d, `${d.name} is the far end of ${t.name}: it removes the outer IP and GRE headers and handles the inner packet ${inner.src} → ${inner.dst} as if it came in on ${t.name}.`);
    if (t.aclIn) {
      const ok = aclCheck(d.acls?.[t.aclIn], this.view(inner));
      this.aclNote(d, t.aclIn, 'in', t.name, inner, ok);
      if (!ok) return this.unreach(d, me.ip, inner, 13);
    }
    if (this.ownIps(d).includes(inner.dst)) return this.local(d, inner);
    if (!isRouting(d)) return;
    this.t(d, `The inner packet is not for ${d.name}, so ${d.name} tries to route it: the TTL goes from ${inner.ttl} to ${inner.ttl - 1}.`);
    if (inner.ttl <= 1) {
      if (inner.icmp?.type === 'echo' || inner.proto !== 'icmp') this.sendIp(d, { src: me.ip, dst: inner.src, ttl: 255, proto: 'icmp', id: inner.id, icmp: { type: 'ttl-exceeded' } });
      return;
    }
    const ok = this.sendIp(d, { ...inner, ttl: inner.ttl - 1 }, me);
    if (ok === 'no-route') this.unreach(d, me.ip, inner, 0);
  }

  /** A packet addressed to this device. */
  private local(d: Device, pkt: Pkt): void {
    const ttl0 = d.kind === 'host' ? 128 : 255;
    if (pkt.proto === 'gre') return d.kind === 'host' ? undefined : this.greIn(d, pkt);
    if (pkt.proto === 'icmp') {
      if (pkt.icmp!.type === 'echo') {
        this.t(d, `It is an ICMP echo request, so ${d.name} answers with an echo reply to ${pkt.src}.`);
        this.sendIp(d, { src: pkt.dst, dst: pkt.src, ttl: ttl0, proto: 'icmp', id: pkt.id, icmp: { type: 'echo-reply' } });
      } else {
        const ty = pkt.icmp!.type;
        this.drop(d, ty === 'echo-reply' ? `The echo reply from ${pkt.src} is back at ${d.name}: the ping worked (a "!").` : ty === 'ttl-exceeded' ? `ICMP Time Exceeded from ${pkt.src} reaches ${d.name}: the packet's TTL ran out at ${pkt.src}.` : `ICMP unreachable from ${pkt.src} reaches ${d.name}: the original packet did not get through${pkt.icmp!.code === 13 ? ' (an ACL blocked it)' : pkt.icmp!.code === 3 ? ' (nothing listens on that port)' : ' (that router had no route)'}.`, 'delivered');
        this.events.push({ dev: d.name, id: pkt.id, type: pkt.icmp!.type, from: pkt.src, ttl: pkt.ttl, code: pkt.icmp!.code });
      }
      return;
    }
    if (pkt.proto === 'udp' && pkt.dns) {
      if (pkt.l4?.sport === 53) {
        this.drop(d, pkt.dns.a ? `The DNS answer reaches ${d.name}: ${pkt.dns.q} is ${pkt.dns.a}.` : `The DNS answer reaches ${d.name}: ${pkt.dns.q} does not exist.`, 'delivered');
        this.events.push({ dev: d.name, id: pkt.id, type: 'dns', from: pkt.src, ttl: pkt.ttl, dns: pkt.dns });
        return;
      }
      // A DNS server answers from its records; anything else answers port unreachable.
      const serves = d.kind === 'host' ? (d.host?.services ?? []).includes(53) : false;
      if (!serves) {
        this.t(d, `${d.name} runs no DNS server (nothing listens on UDP 53).`);
        this.unreach(d, pkt.dst, pkt, 3);
        return;
      }
      const recs = d.host?.records ?? {};
      const key = Object.keys(recs).find((k) => k.toLowerCase() === pkt.dns!.q.toLowerCase().replace(/\.$/, ''));
      this.t(d, key ? `${d.name} is a DNS server: it finds ${pkt.dns.q} = ${recs[key]} in its records and answers.` : `${d.name} is a DNS server but has no record for ${pkt.dns.q}, so it answers "no such name".`);
      this.sendIp(d, { src: pkt.dst, dst: pkt.src, ttl: ttl0, proto: 'udp', id: pkt.id, l4: { sport: 53, dport: pkt.l4!.sport }, dns: { q: pkt.dns.q, a: key ? recs[key] : '' } });
      return;
    }
    if (pkt.proto === 'udp' && pkt.app && pkt.l4) {
      const { sport, dport } = pkt.l4;
      if (pkt.app === 'rep') {
        this.drop(d, `The UDP answer from ${pkt.src} port ${sport} reaches ${d.name}.`, 'delivered');
        this.events.push({ dev: d.name, id: pkt.id, type: 'udp', from: pkt.src, ttl: pkt.ttl });
        return;
      }
      const serves = d.kind === 'host' && (d.host?.services ?? []).includes(dport);
      if (!serves) {
        this.t(d, `UDP to port ${dport}: nothing on ${d.name} listens there.`);
        this.unreach(d, pkt.dst, pkt, 3);
        return;
      }
      this.t(d, `UDP to port ${dport}: ${d.name} runs that service, so it answers.`);
      this.sendIp(d, { src: pkt.dst, dst: pkt.src, ttl: ttl0, proto: 'udp', id: pkt.id, l4: { sport: dport, dport: sport }, app: 'rep' });
      return;
    }
    if (pkt.proto === 'tcp' && pkt.l4) {
      const { sport, dport, flags } = pkt.l4;
      if (flags === 'S') {
        const ti = d.lines.vty.find((l) => l.startsWith('transport input'));
        const can = (p: string) => !ti || ti.includes(p) || ti.includes('all');
        const listening = d.kind === 'host' ? (d.host?.services ?? []).includes(dport) : (dport === 23 && can('telnet')) || (dport === 22 && can('ssh') && !!d.ssh?.on);
        const allowed = d.kind === 'host' || (dport !== 23 && dport !== 22) || vtyAllows(d, pkt.src);
        this.t(d, listening && allowed ? `TCP SYN to port ${dport}: ${d.name} listens there, so it answers SYN-ACK.` : !listening ? `TCP SYN to port ${dport}: nothing on ${d.name} listens there, so it answers RST.` : `TCP SYN to port ${dport}: the VTY access-class on ${d.name} refuses ${pkt.src}, so it answers RST.`);
        this.sendIp(d, { src: pkt.dst, dst: pkt.src, ttl: ttl0, proto: 'tcp', id: pkt.id, l4: { sport: dport, dport: sport, flags: listening && allowed ? 'SA' : 'R' } });
      } else if (flags === 'A') {
        this.drop(d, `The ACK from ${pkt.src} reaches ${d.name}: the three-way handshake is complete.`, 'delivered');
      } else {
        this.drop(d, flags === 'SA' ? `The SYN-ACK from ${pkt.src} reaches ${d.name}: port ${sport} is open, the connection can start.` : `The RST from ${pkt.src} reaches ${d.name}: the connection is refused.`, 'delivered');
        this.events.push({ dev: d.name, id: pkt.id, type: flags === 'SA' ? 'syn-ack' : 'rst', from: pkt.src, ttl: pkt.ttl });
      }
    }
  }

  /** DHCP at a router or layer 3 switch interface: serve it, relay it, or pass a relayed reply back to the client. */
  private dhcpAtL3(d: Device, me: L3If, pkt: Pkt) {
    const dh = pkt.dhcp!;
    if (d.kind === 'host') return;
    if (isServerMsg(dh.op)) {
      // A reply coming back to us as the relay agent: broadcast it on the client's interface.
      const out = l3Ifaces(this.st, d).find((x) => x.ip === dh.giaddr);
      if (!out || pkt.dst !== out.ip && pkt.dst !== me.ip) return;
      this.l3Send(d, out.iface, { src: out.mac, dst: BCAST, ip: { ...pkt, src: out.ip, dst: '255.255.255.255', ttl: 255 } });
      return;
    }
    const server = d.dhcp && !d.dhcp.off && Object.keys(d.dhcp.pools).length > 0;
    if (server) {
      // IOS drops option-82 packets with giaddr 0 (inserted by a snooping switch) unless told to trust them.
      if (dh.opt82 && dh.giaddr === '0.0.0.0' && !d.dhcp!.trustAll && !me.iface.relayTrusted) return;
      const pick = dh.giaddr !== '0.0.0.0' ? dh.giaddr : me.ip;
      const reply = dhcpServe(this.st, d, dh, pick, this.now);
      if (reply) {
        const r: Pkt = { src: me.ip, dst: dh.giaddr !== '0.0.0.0' ? dh.giaddr : '255.255.255.255', ttl: 255, proto: 'udp', id: pkt.id, l4: { sport: 67, dport: dh.giaddr !== '0.0.0.0' ? 67 : 68 }, dhcp: reply };
        if (dh.giaddr !== '0.0.0.0') this.sendIp(d, r);
        else this.l3Send(d, me.iface, { src: me.mac, dst: BCAST, ip: r });
        return;
      }
    }
    if (me.iface.helper?.length && pkt.dst === '255.255.255.255') {
      // A relay agent drops requests that carry option 82 with giaddr 0 (added by a snooping switch) unless trusted.
      if (dh.opt82 && dh.giaddr === '0.0.0.0' && !d.dhcp?.trustAll && !me.iface.relayTrusted) return;
      for (const h of me.iface.helper) {
        this.sendIp(d, { ...pkt, src: me.ip, dst: h, ttl: 255, l4: { sport: 67, dport: 67 }, dhcp: { ...dh, giaddr: dh.giaddr === '0.0.0.0' ? me.ip : dh.giaddr } });
      }
    }
  }

  /** Route and send a packet. `via` is the interface it came in on when forwarding. */
  sendIp(d: Device, pkt: Pkt, via?: L3If): 'sent' | 'no-route' | 'arp' | 'denied' {
    let out: L3If | undefined;
    let nh: string | undefined;
    const l3 = l3Ifaces(this.st, d);
    const local = l3.find((x) => sameNet(pkt.dst, x.ip, x.mask));
    if (d.kind === 'host') {
      if (!l3.length) return this.drop(d, `${d.name} has no IP address, so it cannot send.`), 'no-route';
      out = l3[0];
      nh = local ? pkt.dst : d.host?.gw;
      if (!nh) return this.drop(d, `${pkt.dst} is in another subnet and ${d.name} has no default gateway, so it cannot send the packet.`), 'no-route';
      this.t(d, local ? `${pkt.dst} is in ${d.name}'s own subnet (${network(out.ip, out.mask)}/${maskToLen(out.mask)}), so ${d.name} sends it straight to ${pkt.dst}.` : `${pkt.dst} is not in ${d.name}'s subnet (${network(out.ip, out.mask)}/${maskToLen(out.mask)}), so ${d.name} sends it to its default gateway ${nh}.`);
    } else if (!isRouting(d)) {
      if (local) {
        out = local;
        nh = pkt.dst;
      } else if (d.defaultGateway) {
        out = l3.find((x) => sameNet(d.defaultGateway!, x.ip, x.mask));
        nh = d.defaultGateway;
      }
      if (!out || !nh) return 'no-route';
    } else {
      const hits = lookup(routingTable(this.st, d), pkt.dst);
      if (!hits.length) return this.drop(d, `${d.name}'s routing table has no route for ${pkt.dst} and no default route, so it cannot forward the packet.`), 'no-route';
      const r = hits[pkt.id % hits.length];
      if (this.rec) {
        const txt = routeText(r);
        this.rec.decide(d.name, 'Routing table', txt);
        this.rec.update(d.name, 'Routing table', txt, 'hit');
        const kind = r.code === 'C' || r.code === 'L' ? `a connected network on ${shortIf(r.iface ?? '')}, so the destination is on that link` : r.nh ? `${r.code === 'S' ? 'a static route' : 'an OSPF route'} with next hop ${r.nh}` : `a static route out ${shortIf(r.iface ?? '')}`;
        this.t(d, `Routing table lookup for ${pkt.dst}: the longest match is ${r.net}/${r.len}, ${kind}.${hits.length > 1 ? ` (${hits.length} equal-cost routes share the load; this packet takes one.)` : ''}`);
      }
      if (r.code === 'C' || r.code === 'L') {
        out = l3.find((x) => x.iface.name === r.iface);
        nh = pkt.dst;
      } else if (r.nh) {
        nh = r.nh;
        out = l3.find((x) => sameNet(r.nh!, x.ip, x.mask)) ?? l3.find((x) => x.iface.name === r.iface);
      } else {
        out = l3.find((x) => x.iface.name === r.iface);
        nh = pkt.dst; // exit-interface static: ARP for the destination itself (proxy ARP)
      }
      if (!out) return 'no-route';
    }
    if (out.ip === pkt.dst || (d.kind !== 'host' && l3.some((x) => x.ip === pkt.dst))) {
      // To ourselves (e.g. ping our own address)
      this.local(d, { ...pkt, src: pkt.src || pkt.dst });
      return 'sent';
    }
    // NAT inside to outside happens after routing, before the outbound ACL
    if (via && via.iface.natSide === 'inside' && out.iface.natSide === 'outside' && d.nat) {
      const t = natOut(d, pkt, out, this.now);
      if (!t) return this.drop(d, `NAT has no free outside address left in the pool, so ${d.name} drops the packet.`), 'sent'; // no address left in the pool: dropped silently
      if (t.src !== pkt.src || t.l4?.sport !== pkt.l4?.sport) {
        this.rec?.update(d.name, 'NAT table', `inside local ${pkt.src}${pkt.l4 ? ':' + pkt.l4.sport : ''} = inside global ${t.src}${t.l4 ? ':' + t.l4.sport : ''}`);
        this.t(d, `NAT, inside to outside: the source ${pkt.src}${pkt.l4 ? ':' + pkt.l4.sport : ''} becomes ${t.src}${t.l4 ? ':' + t.l4.sport : ''} (${shortIf(via.iface.name)} is ip nat inside, ${shortIf(out.iface.name)} is ip nat outside).`);
      } else if (this.rec) this.t(d, `NAT does not translate it: the source ${pkt.src} is not matched by the NAT access list.`);
      pkt = t;
    }
    // Outbound access list: only for packets being routed through, never the router's own traffic
    if (via && out.iface.aclOut) {
      const ok = aclCheck(d.acls?.[out.iface.aclOut], this.view(pkt));
      this.aclNote(d, out.iface.aclOut, 'out', out.iface.name, pkt, ok);
      if (!ok) return 'denied';
    }
    if (out.iface.kind === 'tunnel') this.t(d, `The way out is ${out.iface.name}, a GRE tunnel: ${d.name} puts the whole packet inside a new IP packet from ${tunnelSrcIp(this.st, d, out.iface) ?? '?'} to ${out.iface.tunDst ?? '?'} (protocol 47) and routes that one.`);
    if (out.iface.kind === 'tunnel') return this.greSend(d, out.iface, { inner: pkt.src ? pkt : { ...pkt, src: out.ip } }, pkt.id);
    const e = d.arp.find((a) => a.ip === nh && a.iface === out!.iface.name);
    if (e) {
      if (this.rec) {
        this.rec.update(d.name, 'ARP cache', `${nh}  ${e.mac}  ${shortIf(e.iface)}`, 'hit');
        this.t(d, `Its ARP cache has ${nh} at ${e.mac}, so it builds a new frame: source MAC ${out.mac} (its own ${shortIf(out.iface.name)}), destination MAC ${e.mac}.`);
      }
      this.l3Send(d, out.iface, { src: out.mac, dst: e.mac, ip: pkt });
      return 'sent';
    }
    this.t(d, d.kind === 'host' ? `${d.name} does not know ${nh}'s MAC yet, so it holds the packet and broadcasts an ARP request for ${nh}.` : `${d.name} has no ARP entry for ${nh}, so it broadcasts an ARP request and drops this packet (IOS does not hold it: that is the "." in ".!!!!").`);
    // ARP for the next hop. Hosts hold the packet until the reply; IOS devices drop it (the "." in ".!!!!").
    if (d.kind === 'host') this.pending.push({ dev: d.name, nh, pkt, out: out.iface.name });
    this.l3Send(d, out.iface, { src: out.mac, dst: BCAST, arp: { op: 'req', sip: out.ip, smac: out.mac, tip: nh, tmac: '0000.0000.0000' } });
    return 'arp';
  }

  // --- OSPF hellos (224.0.0.5, flooded by switches like any multicast) ---
  ospfHello(d: Device, f: Iface, h: OspfHello) {
    if (f.kind === 'tunnel') return void this.greSend(d, f, { ospf: h }, nextId());
    const mac = f.kind === 'subif' ? parentOf(d, f)!.mac : f.kind === 'svi' ? baseMac(d) : f.mac;
    this.l3Send(d, f, { src: mac, dst: h.v6 ? '3333.0000.0005' : '0100.5e00.0005', ospf: h });
  }

  private ospfRx(d: Device, f: Iface, h: OspfHello) {
    if (d.kind === 'host') return;
    if (!h.v6 && f.aclIn && !aclCheck(d.acls?.[f.aclIn], { src: h.ip, dst: '224.0.0.5', proto: 'ospf' as 'icmp' })) return;
    this.hellos.push({ dev: d.name, iface: f.name, h });
  }

  // --- IPv6 ---
  private own6(d: Device) {
    return l3Ifaces6(this.st, d).flatMap((x) => [x.ll, ...x.addrs.map((a) => a.a)]);
  }

  /** An IPv6 frame arrived on a layer 3 interface (or a PC's NIC). */
  private at6(d: Device, f: Iface, frame: Frame) {
    const me = l3Ifaces6(this.st, d).find((x) => x.iface.name === f.name);
    if (!me) return;
    if (frame.dst !== me.mac && !isMcastMac(frame.dst)) return;
    const pkt = frame.ip6!;
    const dst = parse6(pkt.dst);
    if (dst === undefined) return;
    const mineHere = [me.ll, ...me.addrs.map((a) => a.a)];
    if (isMulticast6(dst)) {
      const joined = dst === ALL_NODES || (dst === ALL_ROUTERS && (isRouting6(d) || !!d.host?.rogueRa)) || mineHere.some((a) => solicited(a) === dst);
      if (!joined) return;
    }
    const t = pkt.icmp?.type;
    if (t === 'ns') {
      const target = parse6(pkt.nd?.target ?? '');
      if (target === undefined || !mineHere.includes(target)) return;
      if (pkt.src !== '::' && pkt.nd?.mac) this.learnNd(d, pkt.src, pkt.nd.mac, f.name);
      this.l3Send(d, f, { src: me.mac, dst: pkt.nd!.mac!, ip6: { src: fmt6(target), dst: pkt.src, hop: 255, proto: 'icmp', id: 0, icmp: { type: 'na' }, nd: { target: fmt6(target), mac: me.mac } } });
      return;
    }
    if (t === 'na') {
      if (pkt.nd?.target && pkt.nd.mac) this.learnNd(d, pkt.nd.target, pkt.nd.mac, f.name);
      return;
    }
    if (t === 'rs' && d.kind === 'host' && d.host?.rogueRa) {
      // lab tool: a PC that answers like a router (a rogue RA), offering its own prefix and itself as the gateway
      this.l3Send(d, f, { src: me.mac, dst: mcastMac(ALL_NODES), ip6: { src: fmt6(me.ll), dst: fmt6(ALL_NODES), hop: 255, proto: 'icmp', id: 0, icmp: { type: 'ra' }, nd: { mac: me.mac, prefixes: [{ a: d.host.rogueRa, len: 64 }], rogue: true } } });
      return;
    }
    if (t === 'rs') {
      if (!isRouting6(d)) return; // only routers (ipv6 unicast-routing) answer router solicitations
      if (f.extra?.some((x) => x.startsWith('ipv6 nd ra suppress'))) return; // RAs suppressed on this interface
      if (pkt.nd?.mac && pkt.src !== '::') this.learnNd(d, pkt.src, pkt.nd.mac, f.name);
      const prefixes = me.addrs.filter((a) => a.len === 64 && !isLinkLocal(a.a)).map((a) => ({ a: fmt6(net6(a.a, 64)), len: 64 }));
      this.l3Send(d, f, { src: me.mac, dst: mcastMac(ALL_NODES), ip6: { src: fmt6(me.ll), dst: fmt6(ALL_NODES), hop: 255, proto: 'icmp', id: 0, icmp: { type: 'ra' }, nd: { mac: me.mac, prefixes } } });
      return;
    }
    if (t === 'ra') {
      if (pkt.nd?.mac) this.learnNd(d, pkt.src, pkt.nd.mac, f.name);
      this.events.push({ dev: d.name, id: 0, type: 'ra', from: pkt.src, ttl: pkt.hop, ra: { prefixes: pkt.nd?.prefixes ?? [], iface: f.name, rogue: pkt.nd?.rogue } });
      return;
    }
    if (isMulticast6(dst)) return;
    if (this.own6(d).includes(dst)) return this.local6(d, pkt);
    if (!isRouting6(d) || isLinkLocal(dst)) return;
    const from = fmt6(me.addrs.find((a) => !isLinkLocal(a.a))?.a ?? me.ll);
    if (pkt.hop <= 1) {
      if (pkt.icmp?.type === 'echo') this.sendIp6(d, { src: from, dst: pkt.src, hop: 64, proto: 'icmp', id: pkt.id, icmp: { type: 'ttl-exceeded' } });
      return;
    }
    const r = this.sendIp6(d, { ...pkt, hop: pkt.hop - 1 }, me);
    if (r === 'no-route' && pkt.icmp?.type === 'echo') this.sendIp6(d, { src: from, dst: pkt.src, hop: 64, proto: 'icmp', id: pkt.id, icmp: { type: 'unreach', code: 0 } });
  }

  private local6(d: Device, pkt: Pkt6) {
    if (pkt.icmp?.type === 'echo') {
      this.sendIp6(d, { src: pkt.dst, dst: pkt.src, hop: d.kind === 'host' ? 128 : 64, proto: 'icmp', id: pkt.id, icmp: { type: 'echo-reply' }, oif: pkt.oif });
      return;
    }
    if (pkt.icmp) this.events.push({ dev: d.name, id: pkt.id, type: pkt.icmp.type as IcmpType, from: pkt.src, ttl: pkt.hop, code: pkt.icmp.code });
  }

  private learnNd(d: Device, ip: string, mac: string, iface: string) {
    d.nd = (d.nd ?? []).filter((e) => !(e.ip === ip && e.iface === iface));
    d.nd.push({ ip, mac, iface, at: this.now });
    const ready = this.pending6.filter((p) => p.dev === d.name && p.nh === ip && p.out === iface);
    this.pending6 = this.pending6.filter((p) => !ready.includes(p));
    for (const p of ready) {
      const out = l3Ifaces6(this.st, d).find((x) => x.iface.name === p.out);
      if (out) this.l3Send(d, out.iface, { src: out.mac, dst: mac, ip6: p.pkt });
    }
  }

  /** A router solicitation from a PC or an autoconfig interface. */
  solicit(d: Device, f: Iface) {
    const me = l3Ifaces6(this.st, d).find((x) => x.iface.name === f.name);
    if (!me) return;
    this.l3Send(d, f, { src: me.mac, dst: mcastMac(ALL_ROUTERS), ip6: { src: fmt6(me.ll), dst: fmt6(ALL_ROUTERS), hop: 255, proto: 'icmp', id: 0, icmp: { type: 'rs' }, nd: { mac: me.mac } } });
  }

  /** Route and send an IPv6 packet (neighbour discovery holds it until the next hop answers). */
  sendIp6(d: Device, pkt: Pkt6, via?: L36If): 'sent' | 'no-route' | 'nd' {
    void via;
    const l3 = l3Ifaces6(this.st, d);
    if (!l3.length) return 'no-route';
    const dst = parse6(pkt.dst)!;
    let out: L36If | undefined;
    let nh: bigint | undefined;
    const byName = (n?: string) => l3.find((x) => x.iface.name === n);
    if (d.kind === 'host') {
      out = l3[0];
      const h = d.host ?? {};
      const onLink = isLinkLocal(dst) || (h.ip6 && inPrefix6(dst, parse6(h.ip6)!, h.len6 ?? 64));
      nh = onLink ? dst : h.gw6 ? parse6(h.gw6) : undefined;
    } else if (isLinkLocal(dst)) {
      out = byName(pkt.oif);
      nh = dst;
    } else {
      const hits = lookup6(routingTable6(this.st, d), dst);
      if (!hits.length) return 'no-route';
      const r = hits[pkt.id % hits.length];
      if (r.code === 'C' || r.code === 'L') [out, nh] = [byName(r.iface), dst];
      else if (r.nh !== undefined) {
        out = isLinkLocal(r.nh) ? byName(r.iface) : l3.find((x) => x.addrs.some((a) => inPrefix6(r.nh!, a.a, a.len))) ?? byName(r.iface);
        nh = r.nh;
      } else [out, nh] = [byName(r.iface), dst];
    }
    if (!out || nh === undefined) return 'no-route';
    if (!pkt.src) {
      const g = isLinkLocal(dst) ? undefined : out.addrs.find((a) => !isLinkLocal(a.a))?.a ?? l3.flatMap((x) => x.addrs).find((a) => !isLinkLocal(a.a))?.a;
      pkt = { ...pkt, src: fmt6(g ?? out.ll) };
    }
    if (this.own6(d).includes(dst)) {
      this.local6(d, pkt);
      return 'sent';
    }
    const nhS = fmt6(nh);
    const e = (d.nd ?? []).find((x) => x.ip === nhS && x.iface === out!.iface.name);
    if (e) {
      this.l3Send(d, out.iface, { src: out.mac, dst: e.mac, ip6: pkt });
      return 'sent';
    }
    this.pending6.push({ dev: d.name, nh: nhS, pkt, out: out.iface.name });
    const sn = solicited(nh);
    this.l3Send(d, out.iface, { src: out.mac, dst: mcastMac(sn), ip6: { src: fmt6(out.ll), dst: fmt6(sn), hop: 255, proto: 'icmp', id: 0, icmp: { type: 'ns' }, nd: { target: nhS, mac: out.mac } } });
    return 'nd';
  }

  private l3Send(d: Device, f: Iface, frame: Frame) {
    if (f.kind === 'svi') return this.switchForward(d, Number(f.name.slice(4)), frame, f.name);
    if (f.kind === 'subif') {
      const p = parentOf(d, f)!;
      return this.wire(d, p, { ...frame, vlan: f.dot1q && !f.dot1q.native ? f.dot1q.vlan : undefined });
    }
    this.wire(d, f, frame);
  }
}

/** Does the vty access-class (if any) let this source in? */
function vtyAllows(d: Device, src: string) {
  const ac = d.lines.vty.find((l) => /^access-class \S+ in$/.test(l));
  if (!ac) return true;
  const name = ac.split(' ')[1];
  return aclCheck(d.acls?.[name], { src, dst: '0.0.0.0', proto: 'tcp', dport: 23 });
}

/** The DHCP server: pick the pool for the relay/interface address, offer the lowest free address, bind on request. */
export function dhcpServe(st: SimState, d: Device, dh: Dhcp, scope: string, now: number): Dhcp | undefined {
  const srv = d.dhcp!;
  const entry = Object.entries(srv.pools).find(([, p]) => p.network && p.mask && sameNet(scope, p.network, p.mask));
  if (!entry) return undefined;
  const [name, pool] = entry;
  const own = new Set(Object.values(st.devices).flatMap((x) => x.ifaces.map((f) => f.ip).filter(Boolean) as string[]));
  const excluded = (ip: string) => srv.excluded.some(([a, b]) => ipToInt(ip) >= ipToInt(a) && ipToInt(ip) <= ipToInt(b));
  let ip = srv.bindings.find((b) => b.mac === dh.chaddr && b.pool === name)?.ip;
  if (!ip) {
    const base = ipToInt(pool.network!);
    const size = 2 ** (32 - maskToLen(pool.mask!));
    for (let i = 1; i < size - 1; i++) {
      const cand = intToIp((base + i) >>> 0);
      if (excluded(cand) || own.has(cand) || srv.bindings.some((b) => b.ip === cand) || (pool.gw ?? []).includes(cand)) continue;
      ip = cand;
      break;
    }
  }
  if (!ip) return undefined;
  const base = { xid: dh.xid, chaddr: dh.chaddr, giaddr: dh.giaddr, yiaddr: ip, mask: pool.mask, gw: pool.gw?.[0], dns: pool.dns?.[0], opt82: dh.opt82 };
  if (dh.op === 'discover') return { ...base, op: 'offer' };
  if (dh.op === 'request') {
    if (dh.yiaddr && dh.yiaddr !== ip) return { ...base, op: 'nak' };
    srv.bindings = srv.bindings.filter((b) => b.mac !== dh.chaddr);
    srv.bindings.push({ ip, mac: dh.chaddr, pool: name, at: now });
    return { ...base, op: 'ack' };
  }
  return undefined;
}

let probeSeq = Number(process.env.SIM_SEED) || 1; // SIM_SEED: tests can vary packet ids
// 16-bit ids, like a real ICMP identifier (PAT shows them as the 'port' of ICMP translations)
const nextId = () => ((probeSeq = (probeSeq * 48271) % 2147483647) % 65535) + 1;

/** Send one ICMP echo from a device and run the network until quiet. */
export function probe(st: SimState, d: Device, dst: string, opts: { ttl?: number; src?: string; now?: number; oif?: string } = {}): PingEvent | undefined {
  const dp = new DataPlane(st, opts.now ?? Date.now());
  const id = nextId();
  if (isIp6(dst)) {
    const r6 = dp.sendIp6(d, { src: opts.src ?? '', dst: norm6(dst)!, hop: opts.ttl ?? (d.kind === 'host' ? 128 : 64), proto: 'icmp', id, icmp: { type: 'echo' }, oif: opts.oif });
    if (r6 === 'no-route') return undefined;
    dp.run();
    return dp.events.find((e) => e.dev === d.name && e.id === id);
  }
  const r = dp.sendIp(d, { src: '', dst, ttl: opts.ttl ?? (d.kind === 'host' ? 128 : 255), proto: 'icmp', id, icmp: { type: 'echo' } });
  // The source address is the outgoing interface's (or the one asked for): fill it in on what was queued.
  fixSource(st, d, dp, dst, opts.src);
  if (r === 'no-route') return undefined;
  dp.run();
  return dp.events.find((e) => e.dev === d.name && e.id === id);
}

/** A packet walk: send one packet (ping, TCP SYN or DNS query) with every decision written down.
 *  Like the real tools it tries again when the first packet is lost (IOS drops it while it ARPs). */
export function walk(st: SimState, d: Device, w: { dst: string; kind: 'ping' | 'tcp' | 'dns'; port?: number; name?: string; rec: Recorder; now?: number }): { outcome: 'ok' | 'failed' | 'lost'; event?: PingEvent; tries: number } {
  const id = nextId();
  const ttl = d.kind === 'host' ? 128 : 255;
  const pkt: Pkt =
    w.kind === 'ping'
      ? { src: '', dst: w.dst, ttl, proto: 'icmp', id, icmp: { type: 'echo' } }
      : w.kind === 'tcp'
        ? { src: '', dst: w.dst, ttl, proto: 'tcp', id, l4: { sport: 49152 + (id % 16000), dport: w.port ?? 80, flags: 'S' } }
        : { src: '', dst: w.dst, ttl, proto: 'udp', id, l4: { sport: 49152 + (id % 16000), dport: 53 }, dns: { q: w.name ?? '' } };
  const what = w.kind === 'ping' ? `a ping (ICMP echo request) to ${w.dst}` : w.kind === 'tcp' ? `a TCP SYN to ${w.dst} port ${w.port ?? 80}` : `a DNS query for ${w.name} to the DNS server ${w.dst}`;
  for (let i = 0; i < 3; i++) {
    const dp = new DataPlane(st, w.now ?? Date.now());
    dp.rec = w.rec;
    w.rec.note(d.name, i === 0 ? `${d.name} sends ${what}.` : `Try ${i + 1}: no answer came back, so ${d.name} sends ${what} again.`);
    const drops = w.rec.drops;
    const r = dp.sendIp(d, { ...pkt, src: '', l4: pkt.l4 && { ...pkt.l4 } });
    fixSource(st, d, dp, w.dst);
    if (r === 'no-route') return { outcome: 'failed', tries: i + 1 };
    dp.run();
    w.rec.end();
    const ev = dp.events.find((e) => e.dev === d.name && e.id === id);
    if (ev) {
      const ok = ev.type === 'echo-reply' || ev.type === 'syn-ack' || (ev.type === 'dns' && !!ev.dns?.a);
      return { outcome: ok ? 'ok' : 'failed', event: ev, tries: i + 1 };
    }
    // Sending again only helps when the packet was lost to ARP; a real drop would just repeat.
    if (w.rec.drops > drops) return { outcome: 'lost', tries: i + 1 };
  }
  return { outcome: 'lost', tries: 3 };
}

/** One TCP connection attempt: 'open', 'refused', 'timeout' or 'unreachable'.
 *  The SYN is retransmitted like real TCP, so a first packet dropped while a router resolves ARP does not matter. */
export function tcpConnect(st: SimState, d: Device, dst: string, port: number, now = Date.now()): 'open' | 'refused' | 'timeout' | 'unreachable' {
  const id = nextId();
  const pkt: Pkt = { src: '', dst, ttl: d.kind === 'host' ? 128 : 255, proto: 'tcp', id, l4: { sport: 49152 + (id % 16000), dport: port, flags: 'S' } };
  for (let i = 0; i < 3; i++) {
    const dp = new DataPlane(st, now);
    const r = dp.sendIp(d, { ...pkt, src: '' });
    fixSource(st, d, dp, dst);
    if (r === 'no-route') return 'unreachable';
    dp.run();
    const ev = dp.events.find((e) => e.dev === d.name && e.id === id);
    if (ev?.type === 'syn-ack') {
      // the third segment of the handshake, so a capture shows SYN, SYN-ACK, ACK
      const ack = new DataPlane(st, now);
      ack.sendIp(d, { ...pkt, src: '', l4: { ...pkt.l4!, flags: 'A' } });
      fixSource(st, d, ack, dst);
      ack.run();
    }
    if (ev) return ev.type === 'syn-ack' ? 'open' : ev.type === 'rst' ? 'refused' : 'unreachable';
  }
  return 'timeout';
}

/** A DNS lookup over UDP 53 through the data plane, so routes, NAT and ACLs on the way all matter. */
export function dnsQuery(st: SimState, d: Device, server: string, name: string, now = Date.now()): { a: string } | 'nx' | 'timeout' | 'unreachable' | 'refused' {
  const id = nextId();
  const pkt: Pkt = { src: '', dst: server, ttl: d.kind === 'host' ? 128 : 255, proto: 'udp', id, l4: { sport: 49152 + (id % 16000), dport: 53 }, dns: { q: name } };
  for (let i = 0; i < 3; i++) {
    const dp = new DataPlane(st, now);
    const r = dp.sendIp(d, { ...pkt, src: '' });
    fixSource(st, d, dp, server);
    if (r === 'no-route') return 'unreachable';
    dp.run();
    const ev = dp.events.find((e) => e.dev === d.name && e.id === id);
    if (!ev) continue;
    if (ev.type === 'dns') return ev.dns?.a ? { a: ev.dns.a } : 'nx';
    return ev.code === 3 ? 'refused' : 'unreachable';
  }
  return 'timeout';
}

/** A request to a UDP service (TFTP 69, RADIUS 1812) through the data plane: 'open' when the service answers. */
export function udpExchange(st: SimState, d: Device, dst: string, port: number, now = Date.now()): 'open' | 'refused' | 'timeout' | 'unreachable' {
  const id = nextId();
  const pkt: Pkt = { src: '', dst, ttl: d.kind === 'host' ? 128 : 255, proto: 'udp', id, l4: { sport: 49152 + (id % 16000), dport: port }, app: 'req' };
  for (let i = 0; i < 3; i++) {
    const dp = new DataPlane(st, now);
    const r = dp.sendIp(d, { ...pkt, src: '' });
    fixSource(st, d, dp, dst);
    if (r === 'no-route') return 'unreachable';
    dp.run();
    const ev = dp.events.find((e) => e.dev === d.name && e.id === id);
    if (!ev) continue;
    if (ev.type === 'udp') return 'open';
    return ev.code === 3 ? 'refused' : 'unreachable';
  }
  return 'timeout';
}

/** Full DHCP exchange for a host: discover, offer, request, ack. Returns the ack or undefined.
 *  Like a real client it retransmits, so a first packet lost to ARP on a relay path does not matter. */
export function dhcpRenew(st: SimState, d: Device, now = Date.now()): Dhcp | undefined {
  const mac = d.ifaces[0].mac;
  const xid = nextId();
  const exchange = (msg: Dhcp, want: Dhcp['op'][]) => {
    for (let i = 0; i < 4; i++) {
      const dp = new DataPlane(st, now);
      dp.dhcpClient(d, msg);
      dp.run();
      const got = dp.events.find((e) => e.dev === d.name && e.type === 'dhcp' && want.includes(e.dhcp!.op))?.dhcp;
      if (got) return got;
    }
    return undefined;
  };
  const offer = exchange({ op: 'discover', xid, chaddr: mac, giaddr: '0.0.0.0' }, ['offer']);
  if (!offer) return undefined;
  const ack = exchange({ op: 'request', xid, chaddr: mac, giaddr: '0.0.0.0', yiaddr: offer.yiaddr }, ['ack', 'nak']);
  return ack?.op === 'ack' ? ack : undefined;
}

/** ping from a device: one mark per echo ('!' reply, '.' timeout, 'U' unreachable). */
export function ping(st: SimState, d: Device, dst: string, count = 5, src?: string, now = Date.now()) {
  const marks: string[] = [];
  for (let i = 0; i < count; i++) {
    const ev = probe(st, d, dst, { src, now });
    marks.push(!ev ? '.' : ev.type === 'echo-reply' ? '!' : ev.type === 'unreach' ? 'U' : '.');
  }
  return marks;
}

/** Packets are created with an empty source; set it to the exit interface address (what IOS and hosts do). */
function fixSource(st: SimState, d: Device, dp: DataPlane, dst: string, forced?: string) {
  const l3 = l3Ifaces(st, d);
  let src = forced ?? (d.kind === 'host' ? d.host?.ip : undefined);
  if (!src) {
    const local = l3.find((x) => sameNet(dst, x.ip, x.mask));
    if (local) src = local.ip;
    else if (!isRouting(d)) src = l3.find((x) => d.defaultGateway && sameNet(d.defaultGateway, x.ip, x.mask))?.ip;
    else {
      const r = lookup(routingTable(st, d), dst)[0];
      if (r) src = (r.nh ? l3.find((x) => sameNet(r.nh!, x.ip, x.mask)) : l3.find((x) => x.iface.name === r.iface))?.ip;
    }
  }
  const fill = (f: Frame) => {
    if (f.ip && !f.ip.src) f.ip.src = src ?? '0.0.0.0';
    if (f.ip?.gre?.inner && !f.ip.gre.inner.src) f.ip.gre.inner.src = src ?? '0.0.0.0';
  };
  dp.queue.forEach((q) => fill(q.frame));
  dp.pending.forEach((p) => !p.pkt.src && (p.pkt.src = src ?? '0.0.0.0'));
}

/** SLAAC: send a router solicitation on an interface; returns the advertised /64 prefix and the router. */
export function solicitRouter(st: SimState, d: Device, f: Iface, now = Date.now()) {
  const dp = new DataPlane(st, now);
  dp.solicit(d, f);
  dp.run();
  const evs = dp.events.filter((e) => e.dev === d.name && e.type === 'ra' && e.ra?.iface === f.name && e.ra.prefixes.length);
  // A host that hears a rogue RA uses it (the attack RA guard stops): the rogue answers too, and its RA is the one shown.
  const ev = evs.find((e) => e.ra?.rogue) ?? evs[0];
  return ev ? { prefix: ev.ra!.prefixes[0], router: ev.from } : undefined;
}

/** Keep SLAAC addresses current: PCs set to automatic IPv6, and router interfaces with ipv6 address autoconfig. */
export function refreshSlaac(st: SimState, now = Date.now()) {
  for (const d of Object.values(st.devices)) {
    if (d.kind === 'host') {
      const h = d.host;
      if (!h?.auto6) continue;
      const r = solicitRouter(st, d, d.ifaces[0], now);
      if (r) Object.assign(h, { ip6: fmt6(withEui(parse6(r.prefix.a)!, d.ifaces[0].mac), true), len6: 64, gw6: r.router.toLowerCase(), slaac6: true });
      else if (h.slaac6) h.ip6 = h.gw6 = h.len6 = h.slaac6 = undefined;
      continue;
    }
    for (const f of d.ifaces) {
      if (!f.v6?.auto) continue;
      const r = protoUp(st, d, f) ? solicitRouter(st, d, f, now) : undefined;
      const mac = f.kind === 'subif' ? parentOf(d, f)!.mac : f.kind === 'svi' ? baseMac(d) : f.mac;
      f.v6.learned = r ? { a: fmt6(withEui(parse6(r.prefix.a)!, mac)), len: 64, gw: r.router } : undefined;
    }
  }
}

export const fmtIfShort = shortIf;
export { ipToInt };

// ---------- SPAN, RA guard and packet capture ----------

/** Is this port the destination of a SPAN session? (A monitoring port neither forwards nor takes in normal traffic.) */
export function spanDst(d: Device, f: Iface): boolean {
  return Object.values(d.span ?? {}).some((s) => s.dst === f.name);
}
/** RA guard: an attached policy with device-role host (the default) drops router advertisements arriving on the port. */
function raGuarded(d: Device, phys: Iface, port: Iface): boolean {
  const name = phys.raGuard ?? port.raGuard;
  if (name === undefined) return false;
  return (d.raPolicies?.[name]?.role ?? 'host') === 'host';
}

const PROTO_PORTS: Record<number, string> = { 22: 'SSH', 23: 'TELNET', 49: 'TACACS+', 53: 'DNS', 67: 'DHCP', 68: 'DHCP', 69: 'TFTP', 80: 'HTTP', 123: 'NTP', 161: 'SNMP', 443: 'TLS', 514: 'Syslog', 1812: 'RADIUS' };
/** One Wireshark-style summary line for a frame: source, destination, protocol, info. */
export function frameSummary(fr: Frame): { src: string; dst: string; proto: string; info: string } {
  const tag = fr.vlan !== undefined ? ` [802.1Q VLAN ${fr.vlan}]` : '';
  if (fr.arp) {
    const a = fr.arp;
    return { src: a.smac, dst: fr.dst === BCAST ? 'Broadcast' : fr.dst, proto: 'ARP', info: (a.op === 'req' ? `Who has ${a.tip}? Tell ${a.sip}` : `${a.sip} is at ${a.smac}`) + tag };
  }
  if (fr.ospf) return { src: fr.ospf.ip, dst: fr.ospf.v6 ? 'ff02::5' : '224.0.0.5', proto: fr.ospf.v6 ? 'OSPFv3' : 'OSPF', info: `Hello Packet (router ID ${fr.ospf.rid}, area ${fr.ospf.area})` + tag };
  if (fr.ip6) {
    const p = fr.ip6;
    const ty = p.icmp?.type;
    const info = ty === 'echo' ? 'Echo (ping) request' : ty === 'echo-reply' ? 'Echo (ping) reply' : ty === 'ns' ? `Neighbor Solicitation for ${p.nd?.target ?? ''}` : ty === 'na' ? `Neighbor Advertisement ${p.nd?.target ?? ''}` : ty === 'rs' ? 'Router Solicitation' : ty === 'ra' ? `Router Advertisement (prefix ${p.nd?.prefixes?.map((x) => `${x.a}/${x.len}`).join(', ') || 'none'})` : ty ?? 'IPv6';
    return { src: p.src, dst: p.dst, proto: 'ICMPv6', info: info + tag };
  }
  const p = fr.ip;
  if (!p) return { src: fr.src, dst: fr.dst, proto: 'Ethernet', info: tag.trim() };
  if (p.dhcp) return { src: p.src, dst: p.dst, proto: 'DHCP', info: `DHCP ${p.dhcp.op[0].toUpperCase()}${p.dhcp.op.slice(1)} - Transaction ID 0x${(p.dhcp.xid >>> 0).toString(16)}` + tag };
  if (p.proto === 'icmp') {
    const ty = p.icmp?.type;
    const info = ty === 'echo' ? `Echo (ping) request  id=0x${(p.id & 0xffff).toString(16).padStart(4, '0')}, ttl=${p.ttl}` : ty === 'echo-reply' ? `Echo (ping) reply    id=0x${(p.id & 0xffff).toString(16).padStart(4, '0')}, ttl=${p.ttl}` : ty === 'ttl-exceeded' ? 'Time-to-live exceeded (Time to live exceeded in transit)' : `Destination unreachable (${p.icmp?.code === 13 ? 'Communication administratively filtered' : p.icmp?.code === 3 ? 'Port unreachable' : p.icmp?.code === 1 ? 'Host unreachable' : 'Network unreachable'})`;
    return { src: p.src, dst: p.dst, proto: 'ICMP', info: info + tag };
  }
  if (p.proto === 'gre') return { src: p.src, dst: p.dst, proto: 'GRE', info: (p.gre?.inner ? `Encapsulated ${p.gre.inner.src} → ${p.gre.inner.dst}` : 'Encapsulated OSPF Hello') + tag };
  const l4 = p.l4!;
  if (p.proto === 'udp') {
    if (p.dns) return { src: p.src, dst: p.dst, proto: 'DNS', info: (p.dns.a === undefined ? `Standard query A ${p.dns.q}` : p.dns.a ? `Standard query response A ${p.dns.q} A ${p.dns.a}` : `Standard query response A ${p.dns.q} No such name`) + tag };
    const svc = PROTO_PORTS[l4.dport] ?? PROTO_PORTS[l4.sport];
    return { src: p.src, dst: p.dst, proto: svc ?? 'UDP', info: `${l4.sport} → ${l4.dport} Len=${svc === 'RADIUS' ? 64 : 32}${p.app === 'rep' ? ' (reply)' : ''}` + tag };
  }
  const flags = l4.flags === 'S' ? '[SYN]' : l4.flags === 'SA' ? '[SYN, ACK]' : l4.flags === 'R' ? '[RST, ACK]' : '[ACK]';
  return { src: p.src, dst: p.dst, proto: 'TCP', info: `${l4.sport} → ${l4.dport} ${flags}${PROTO_PORTS[l4.dport] ? ` (${PROTO_PORTS[l4.dport]})` : ''}` + tag };
}

/** Record a frame in a PC's capture buffer (what Wireshark on that PC would list). */
export function capture(d: Device, fr: Frame, now: number) {
  const h = d.host;
  if (!h || h.wlc || h.api || h.ap) return;
  const s = frameSummary(fr);
  const n = (h.capN = (h.capN ?? 0) + 1);
  const t = new Date(now).toISOString().slice(11, 23);
  const buf = (h.capture ??= []);
  buf.push(`${String(n).padStart(4)}  ${t}  ${s.src.padEnd(17)} ${s.dst.padEnd(17)} ${s.proto.padEnd(8)} ${s.info}`);
  if (buf.length > 300) buf.splice(0, buf.length - 300);
}
