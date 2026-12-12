// The simulator's data plane: link and protocol state, DTP, EtherChannel, spanning tree, VLAN switching, ARP and IPv4 forwarding.
import {
  allowedSet, findIface, ipToInt, intToIp, maskToLen, network, sameNet, shortIf,
  type Device, type Iface, type SimState, type StaticRoute, type ChannelMode,
} from './model.js';
import { aclCheck } from './sec.js';
import { activeVips, forwardSyslog, hsrpUpdate, natIn, natOut } from './svc.js';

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
  return !!p && p[1].adminUp && !p[1].errDisabled;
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
    case 'svi': {
      const v = Number(f.name.slice(4));
      return vlanExists(d, v) && l2Ports(st, d).some((p) => carries(st, d, p, v));
    }
  }
}

export type IfStatus = 'up' | 'down' | 'administratively down';
export const lineStatus = (st: SimState, d: Device, f: Iface): IfStatus =>
  !f.adminUp ? 'administratively down' : f.kind === 'svi' || f.kind === 'subif' || f.kind === 'po' ? (protoUp(st, d, f) ? 'up' : 'down') : f.kind === 'loop' || physUp(st, d, f) ? 'up' : 'down';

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
      const dx = (x: Iface) => x.duplex ?? 'full';
      if (dx(f) !== dx(pf)) {
        const k = `duplex|${f.name}|${dx(f)}`;
        now.add(k);
        if (!d.seen?.includes(k)) say(d, `%CDP-4-DUPLEX_MISMATCH: duplex mismatch discovered on ${f.name} (${dx(f) === 'full' ? 'not half duplex' : 'not full duplex'}), with ${pd.hostname} ${pf.name} (${dx(pf)} duplex).`);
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
  code: 'C' | 'L' | 'S';
  net: string;
  len: number;
  ad: number;
  metric: number;
  nh?: string;
  iface?: string;
  candidateDefault?: boolean;
}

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

// ---------- packets ----------

interface Arp { op: 'req' | 'rep'; sip: string; smac: string; tip: string; tmac: string }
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
  proto: 'icmp' | 'tcp' | 'udp';
  id: number;
  icmp?: { type: IcmpType; code?: number };
  l4?: { sport: number; dport: number; flags?: 'S' | 'SA' | 'R' };
  dhcp?: Dhcp;
}
interface Frame { src: string; dst: string; vlan?: number; arp?: Arp; ip?: Pkt }
interface Delivery { dev: string; iface: string; frame: Frame }

export interface PingEvent { dev: string; id: number; type: IcmpType | 'syn-ack' | 'rst' | 'dhcp'; from: string; ttl: number; code?: number; dhcp?: Dhcp }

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
  steps = 0;
  storm = false;
  constructor(private st: SimState, private now = Date.now()) {}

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
      if (!d || !f || !protoUp(this.st, d, f)) continue;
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
    if (!physUp(this.st, d, f)) return;
    const p = peerOf(this.st, d, f);
    if (p) this.queue.push({ dev: p[0].name, iface: p[1].name, frame });
  }

  private log(d: Device, line: string) {
    emitLog(this.st, d.name, `*${timestamp(this.now)}: ${line}`);
  }

  private receive(d: Device, f: Iface, frame: Frame) {
    if (f.kind === 'phys' && f.switchport) {
      const l = logicalOf(this.st, d, f);
      return l && this.switchIngress(d, l, frame, f);
    }
    if (f.kind === 'nic') return frame.vlan === undefined && this.hostReceive(d, f, frame);
    // Routed port: untagged to the main interface (or the native subinterface), tagged to the matching subinterface.
    let target: Iface | undefined;
    if (frame.vlan === undefined) {
      target = f.ip ? f : d.ifaces.find((s) => s.kind === 'subif' && s.name.startsWith(f.name + '.') && s.dot1q?.native);
    } else {
      target = d.ifaces.find((s) => s.kind === 'subif' && s.name.startsWith(f.name + '.') && s.dot1q?.vlan === frame.vlan && !s.dot1q?.native);
    }
    if (!target || !target.ip || !protoUp(this.st, d, target)) return;
    this.l3Receive(d, { iface: target, ip: target.ip, mask: target.mask!, mac: f.mac }, { ...frame, vlan: undefined });
  }

  // --- layer 2 switching (on logical ports: a bundled EtherChannel is one port) ---
  private switchIngress(d: Device, port: Iface, frame: Frame, phys: Iface) {
    let vlan: number;
    if (opMode(this.st, d, port) === 'access') {
      if (frame.vlan !== undefined) return; // tagged frames are dropped on access ports
      vlan = port.accessVlan;
    } else {
      vlan = frame.vlan ?? port.nativeVlan;
    }
    if (!carries(this.st, d, port, vlan) || !this.fwd(d, port, vlan)) return;
    if (!this.portSecurity(d, port, frame.src, vlan)) return;
    if (!this.snoop(d, port, vlan, frame)) return;
    if (frame.arp && !this.dai(d, port, vlan, frame.arp)) return;
    void phys;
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
    if (frame.dst === BCAST) {
      if (from !== svi?.name) toSvi();
      return this.flood(d, vlan, frame, from);
    }
    if (frame.dst === baseMac(d) && from !== svi?.name) return toSvi();
    const secure = d.ifaces.find((f) => f.psec?.on && f.psec.macs.some((m) => m.mac === frame.dst && m.vlan === vlan));
    const e = secure ? { port: secure.name } : d.mac.find((m) => m.vlan === vlan && m.mac === frame.dst && this.now - m.at < MAC_AGE_MS);
    if (e) {
      if (e.port === from) return;
      const p = findIface(d, e.port);
      if (p && carries(this.st, d, p, vlan) && this.fwd(d, p, vlan)) return this.egress(d, p, vlan, frame);
    }
    this.flood(d, vlan, frame, from);
  }

  private flood(d: Device, vlan: number, frame: Frame, from: string) {
    for (const p of l2Ports(this.st, d)) if (p.name !== from && carries(this.st, d, p, vlan) && this.fwd(d, p, vlan)) this.egress(d, p, vlan, frame);
  }

  private egress(d: Device, p: Iface, vlan: number, frame: Frame) {
    const tagged = opMode(this.st, d, p) === 'trunk' && vlan !== p.nativeVlan;
    const out = { ...frame, vlan: tagged ? vlan : undefined };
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
    for (const p of ready) this.l3Send(d, findIface(d, p.out)!, { src: this.l3Mac(d, findIface(d, p.out)!), dst: mac, ip: p.pkt });
  }

  private l3Mac(d: Device, f: Iface) {
    return f.kind === 'subif' ? parentOf(d, f)!.mac : f.kind === 'svi' ? baseMac(d) : f.mac;
  }

  private view(p: Pkt) {
    return {
      src: p.src, dst: p.dst, proto: p.proto,
      icmpType: p.icmp ? ({ echo: 'echo', 'echo-reply': 'echo-reply', unreach: 'unreachable', 'ttl-exceeded': 'time-exceeded' } as const)[p.icmp.type] : undefined,
      sport: p.l4?.sport, dport: p.l4?.dport, ackOrRst: p.l4?.flags === 'SA' || p.l4?.flags === 'R',
    };
  }

  private unreach(d: Device, from: string, pkt: Pkt, code: number) {
    if (pkt.icmp && pkt.icmp.type !== 'echo') return; // never answer an ICMP error with another
    // IOS rate-limits unreachables (one per 500 ms), which is why a blocked ping shows U.U.U
    const r = unreachRate.get(d);
    if (r && r.now === this.now) {
      r.n++;
      if (r.n % 2 === 1) return;
    } else unreachRate.set(d, { now: this.now, n: 0 });
    this.sendIp(d, { src: from, dst: pkt.src, ttl: 255, proto: 'icmp', id: pkt.id, icmp: { type: 'unreach', code } });
  }

  private l3Receive(d: Device, me: L3If, frame: Frame) {
    const vips = d.kind === 'host' ? [] : activeVips(d, me.iface);
    if (frame.dst !== BCAST && frame.dst !== me.mac && !vips.some((v) => v.mac === frame.dst)) return;
    if (!me.ip) return;
    if (frame.arp) {
      const a = frame.arp;
      const vip = vips.find((v) => v.ip === a.tip);
      if (vip) {
        // HSRP: the active router answers for the virtual IP with the virtual MAC
        this.learnArp(d, a.sip, a.smac, me.iface.name);
        if (a.op === 'req') this.l3Send(d, me.iface, { src: vip.mac, dst: a.smac, arp: { op: 'rep', sip: vip.ip, smac: vip.mac, tip: a.sip, tmac: a.smac } });
        return;
      }
      if (a.tip !== me.ip) return;
      this.learnArp(d, a.sip, a.smac, me.iface.name);
      if (a.op === 'req') this.l3Send(d, me.iface, { src: me.mac, dst: a.smac, arp: { op: 'rep', sip: me.ip, smac: me.mac, tip: a.sip, tmac: a.smac } });
      return;
    }
    let pkt = frame.ip;
    if (!pkt) return;
    // Inbound access list (applies to everything entering the interface)
    if (d.kind !== 'host' && me.iface.aclIn && !(pkt.dhcp && pkt.dst === '255.255.255.255' && false)) {
      if (!aclCheck(d.acls?.[me.iface.aclIn], this.view(pkt))) return this.unreach(d, me.ip, pkt, 13);
    }
    if (pkt.dhcp) return this.dhcpAtL3(d, me, pkt);
    if (pkt.dst === '255.255.255.255') return;
    // NAT outside to inside happens before routing
    if (me.iface.natSide === 'outside' && d.nat) pkt = natIn(d, pkt);
    if (this.ownIps(d).includes(pkt.dst) || vips.some((v) => v.ip === pkt!.dst) || (d.kind === 'host' && pkt.dst === d.host?.ip)) return this.local(d, pkt);
    if (!isRouting(d)) return;
    if (pkt.ttl <= 1) {
      if (pkt.icmp?.type === 'echo' || pkt.proto !== 'icmp') this.sendIp(d, { src: me.ip, dst: pkt.src, ttl: 255, proto: 'icmp', id: pkt.id, icmp: { type: 'ttl-exceeded' } });
      return;
    }
    const ok = this.sendIp(d, { ...pkt, ttl: pkt.ttl - 1 }, me);
    if (ok === 'no-route') this.unreach(d, me.ip, pkt, 0);
    if (ok === 'denied') this.unreach(d, me.ip, pkt, 13);
  }

  /** A packet addressed to this device. */
  private local(d: Device, pkt: Pkt) {
    const ttl0 = d.kind === 'host' ? 128 : 255;
    if (pkt.proto === 'icmp') {
      if (pkt.icmp!.type === 'echo') this.sendIp(d, { src: pkt.dst, dst: pkt.src, ttl: ttl0, proto: 'icmp', id: pkt.id, icmp: { type: 'echo-reply' } });
      else this.events.push({ dev: d.name, id: pkt.id, type: pkt.icmp!.type, from: pkt.src, ttl: pkt.ttl, code: pkt.icmp!.code });
      return;
    }
    if (pkt.proto === 'tcp' && pkt.l4) {
      const { sport, dport, flags } = pkt.l4;
      if (flags === 'S') {
        const ti = d.lines.vty.find((l) => l.startsWith('transport input'));
        const can = (p: string) => !ti || ti.includes(p) || ti.includes('all');
        const listening = d.kind === 'host' ? (d.host?.services ?? []).includes(dport) : (dport === 23 && can('telnet')) || (dport === 22 && can('ssh') && !!d.ssh?.on);
        const allowed = d.kind === 'host' || (dport !== 23 && dport !== 22) || vtyAllows(d, pkt.src);
        this.sendIp(d, { src: pkt.dst, dst: pkt.src, ttl: ttl0, proto: 'tcp', id: pkt.id, l4: { sport: dport, dport: sport, flags: listening && allowed ? 'SA' : 'R' } });
      } else this.events.push({ dev: d.name, id: pkt.id, type: flags === 'SA' ? 'syn-ack' : 'rst', from: pkt.src, ttl: pkt.ttl });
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
      if (!l3.length) return 'no-route';
      out = l3[0];
      nh = local ? pkt.dst : d.host?.gw;
      if (!nh) return 'no-route';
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
      if (!hits.length) return 'no-route';
      const r = hits[pkt.id % hits.length];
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
      if (!t) return 'sent'; // no address left in the pool: dropped silently
      pkt = t;
    }
    // Outbound access list: only for packets being routed through, never the router's own traffic
    if (via && out.iface.aclOut && !aclCheck(d.acls?.[out.iface.aclOut], this.view(pkt))) return 'denied';
    const e = d.arp.find((a) => a.ip === nh && a.iface === out!.iface.name);
    if (e) {
      this.l3Send(d, out.iface, { src: out.mac, dst: e.mac, ip: pkt });
      return 'sent';
    }
    // ARP for the next hop. Hosts hold the packet until the reply; IOS devices drop it (the "." in ".!!!!").
    if (d.kind === 'host') this.pending.push({ dev: d.name, nh, pkt, out: out.iface.name });
    this.l3Send(d, out.iface, { src: out.mac, dst: BCAST, arp: { op: 'req', sip: out.ip, smac: out.mac, tip: nh, tmac: '0000.0000.0000' } });
    return 'arp';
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

let probeSeq = 1;
// 16-bit ids, like a real ICMP identifier (PAT shows them as the 'port' of ICMP translations)
const nextId = () => ((probeSeq = (probeSeq * 48271) % 2147483647) % 65535) + 1;

/** Send one ICMP echo from a device and run the network until quiet. */
export function probe(st: SimState, d: Device, dst: string, opts: { ttl?: number; src?: string; now?: number } = {}): PingEvent | undefined {
  const dp = new DataPlane(st, opts.now ?? Date.now());
  const id = nextId();
  const r = dp.sendIp(d, { src: '', dst, ttl: opts.ttl ?? (d.kind === 'host' ? 128 : 255), proto: 'icmp', id, icmp: { type: 'echo' } });
  // The source address is the outgoing interface's (or the one asked for): fill it in on what was queued.
  fixSource(st, d, dp, dst, opts.src);
  if (r === 'no-route') return undefined;
  dp.run();
  return dp.events.find((e) => e.dev === d.name && e.id === id);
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
    if (ev) return ev.type === 'syn-ack' ? 'open' : ev.type === 'rst' ? 'refused' : 'unreachable';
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
  const fill = (f: Frame) => f.ip && !f.ip.src && (f.ip.src = src ?? '0.0.0.0');
  dp.queue.forEach((q) => fill(q.frame));
  dp.pending.forEach((p) => !p.pkt.src && (p.pkt.src = src ?? '0.0.0.0'));
}

export const fmtIfShort = shortIf;
export { ipToInt };
