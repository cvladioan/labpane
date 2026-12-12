// The simulator's data plane: link and protocol state, DTP, VLAN switching, ARP and IPv4 forwarding.
import {
  allowedSet, findIface, ipToInt, maskToLen, network, sameNet, shortIf,
  type Device, type Iface, type SimState, type StaticRoute,
} from './model.js';

export const BCAST = 'ffff.ffff.ffff';
const MAC_AGE_MS = 300_000;

// ---------- topology and state ----------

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

/** Physical layer: cable present and both ends not shut down. */
export function linkUp(st: SimState, d: Device, f: Iface): boolean {
  if (f.kind !== 'phys' && f.kind !== 'nic') return false;
  if (!f.adminUp) return false;
  const p = peerOf(st, d, f);
  return !!p && p[1].adminUp;
}

/** Operational switchport mode after DTP. */
export function opMode(st: SimState, d: Device, f: Iface): 'access' | 'trunk' {
  if (f.mode === 'access') return 'access';
  if (f.mode === 'trunk') return 'trunk';
  const p = peerOf(st, d, f);
  const peer = p && p[1].switchport && (p[0].kind === 'switch' || p[0].kind === 'l3switch') ? p[1] : undefined;
  if (!peer || !linkUp(st, d, f)) return 'access';
  const peerSendsTrunk = (peer.mode === 'trunk' && !peer.nonegotiate) || peer.mode === 'dynamic desirable';
  if (f.mode === 'dynamic desirable') return peerSendsTrunk || peer.mode === 'dynamic auto' ? 'trunk' : 'access';
  return peerSendsTrunk ? 'trunk' : 'access'; // dynamic auto
}

/** Does this switchport forward frames for `vlan` right now? */
export function carries(st: SimState, d: Device, f: Iface, vlan: number): boolean {
  if (!f.switchport || f.kind !== 'phys' || !linkUp(st, d, f) || !vlanExists(d, vlan)) return false;
  return opMode(st, d, f) === 'access' ? f.accessVlan === vlan : allowedSet(f.allowed).has(vlan);
}

/** Line protocol. */
export function protoUp(st: SimState, d: Device, f: Iface): boolean {
  if (!f.adminUp) return false;
  switch (f.kind) {
    case 'phys':
    case 'nic':
      return linkUp(st, d, f);
    case 'subif': {
      const p = parentOf(d, f);
      return !!p && linkUp(st, d, p);
    }
    case 'loop':
      return true;
    case 'svi': {
      const v = Number(f.name.slice(4));
      return vlanExists(d, v) && d.ifaces.some((p) => p.kind === 'phys' && carries(st, d, p, v));
    }
  }
}

export type IfStatus = 'up' | 'down' | 'administratively down';
export const lineStatus = (st: SimState, d: Device, f: Iface): IfStatus =>
  !f.adminUp ? 'administratively down' : f.kind === 'svi' ? (protoUp(st, d, f) ? 'up' : 'down') : f.kind === 'subif' ? (protoUp(st, d, f) ? 'up' : 'down') : f.kind === 'loop' || linkUp(st, d, f) ? 'up' : 'down';

/** Snapshot of every interface's state, used to log changes after a command. */
export function snapshot(st: SimState): Map<string, { line: IfStatus; proto: boolean }> {
  const m = new Map<string, { line: IfStatus; proto: boolean }>();
  for (const d of Object.values(st.devices)) for (const f of d.ifaces) m.set(`${d.name}|${f.name}`, { line: lineStatus(st, d, f), proto: protoUp(st, d, f) });
  return m;
}

/** Compare two snapshots: write IOS-style log lines on the devices whose interfaces changed, flush stale tables. */
export function logChanges(st: SimState, before: Map<string, { line: IfStatus; proto: boolean }>, now = Date.now()): Record<string, string[]> {
  const after = snapshot(st);
  const out: Record<string, string[]> = {};
  const stamp = timestamp(now);
  for (const [k, a] of after) {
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
    }
    if (lines.length) {
      (out[dn] ??= []).push(...lines);
      d.log.push(...lines);
      if (d.log.length > 200) d.log.splice(0, d.log.length - 200);
    }
  }
  return out;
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
    if (f.kind === 'phys' && f.switchport) continue;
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
interface Pkt { src: string; dst: string; ttl: number; icmp: { type: IcmpType; id: number } }
interface Frame { src: string; dst: string; vlan?: number; arp?: Arp; ip?: Pkt }
interface Delivery { dev: string; iface: string; frame: Frame }

export interface PingEvent { dev: string; id: number; type: IcmpType; from: string; ttl: number }

/** One run of the data plane. Events go in a queue and are processed until quiet (bounded, in case of loops). */
export class DataPlane {
  queue: Delivery[] = [];
  events: PingEvent[] = [];
  pending: { dev: string; nh: string; pkt: Pkt; out: string }[] = [];
  steps = 0;
  storm = false;
  hops: { dev: string; iface: string; dir: 'in' | 'out'; vlan?: number; frame: string }[] = [];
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
  private wire(d: Device, f: Iface, frame: Frame) {
    if (!linkUp(this.st, d, f)) return;
    const p = peerOf(this.st, d, f);
    if (p) this.queue.push({ dev: p[0].name, iface: p[1].name, frame });
  }

  private receive(d: Device, f: Iface, frame: Frame) {
    if (f.kind === 'phys' && f.switchport) return this.switchIngress(d, f, frame);
    if (f.kind === 'nic') return frame.vlan === undefined && this.l3Receive(d, { iface: f, ip: d.host?.ip ?? '', mask: d.host?.mask ?? '', mac: f.mac }, frame);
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

  // --- layer 2 switching ---
  private switchIngress(d: Device, port: Iface, frame: Frame) {
    let vlan: number;
    if (opMode(this.st, d, port) === 'access') {
      if (frame.vlan !== undefined) return; // tagged frames are dropped on access ports
      vlan = port.accessVlan;
    } else {
      vlan = frame.vlan ?? port.nativeVlan;
    }
    if (!carries(this.st, d, port, vlan)) return;
    if (frame.src !== BCAST) {
      d.mac = d.mac.filter((e) => !(e.vlan === vlan && e.mac === frame.src));
      d.mac.push({ vlan, mac: frame.src, port: port.name, at: this.now });
    }
    this.switchForward(d, vlan, { ...frame, vlan: undefined }, port.name);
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
    const e = d.mac.find((m) => m.vlan === vlan && m.mac === frame.dst && this.now - m.at < MAC_AGE_MS);
    if (e) {
      if (e.port === from) return;
      const p = findIface(d, e.port);
      if (p && carries(this.st, d, p, vlan)) return this.egress(d, p, vlan, frame);
    }
    this.flood(d, vlan, frame, from);
  }

  private flood(d: Device, vlan: number, frame: Frame, from: string) {
    for (const p of d.ifaces) if (p.name !== from && p.kind === 'phys' && carries(this.st, d, p, vlan)) this.egress(d, p, vlan, frame);
  }

  private egress(d: Device, p: Iface, vlan: number, frame: Frame) {
    const tagged = opMode(this.st, d, p) === 'trunk' && vlan !== p.nativeVlan;
    this.wire(d, p, { ...frame, vlan: tagged ? vlan : undefined });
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

  private l3Receive(d: Device, me: L3If, frame: Frame) {
    if (frame.dst !== BCAST && frame.dst !== me.mac) return;
    if (!me.ip) return;
    if (frame.arp) {
      const a = frame.arp;
      if (a.tip !== me.ip) return;
      this.learnArp(d, a.sip, a.smac, me.iface.name);
      if (a.op === 'req') this.l3Send(d, me.iface, { src: me.mac, dst: a.smac, arp: { op: 'rep', sip: me.ip, smac: me.mac, tip: a.sip, tmac: a.smac } });
      return;
    }
    const pkt = frame.ip;
    if (!pkt) return;
    if (this.ownIps(d).includes(pkt.dst) || (d.kind === 'host' && pkt.dst === d.host?.ip)) {
      if (pkt.icmp.type === 'echo') this.sendIp(d, { src: pkt.dst, dst: pkt.src, ttl: d.kind === 'host' ? 128 : 255, icmp: { type: 'echo-reply', id: pkt.icmp.id } });
      else this.events.push({ dev: d.name, id: pkt.icmp.id, type: pkt.icmp.type, from: pkt.src, ttl: pkt.ttl });
      return;
    }
    const routing = d.kind === 'router' || (d.kind === 'l3switch' && d.ipRouting);
    if (!routing) return;
    if (pkt.ttl <= 1) {
      if (pkt.icmp.type === 'echo') this.sendIp(d, { src: me.ip, dst: pkt.src, ttl: 255, icmp: { type: 'ttl-exceeded', id: pkt.icmp.id } });
      return;
    }
    const ok = this.sendIp(d, { ...pkt, ttl: pkt.ttl - 1 }, me.ip);
    if (ok === 'no-route' && pkt.icmp.type === 'echo') this.sendIp(d, { src: me.ip, dst: pkt.src, ttl: 255, icmp: { type: 'unreach', id: pkt.icmp.id } });
  }

  /** Route and send a packet. `via` is set when forwarding (not originating). */
  sendIp(d: Device, pkt: Pkt, via?: string): 'sent' | 'no-route' | 'arp' {
    let out: L3If | undefined;
    let nh: string | undefined;
    const l3 = l3Ifaces(this.st, d);
    const local = l3.find((x) => sameNet(pkt.dst, x.ip, x.mask));
    if (d.kind === 'host') {
      if (!l3.length) return 'no-route';
      out = l3[0];
      nh = local ? pkt.dst : d.host?.gw;
      if (!nh) return 'no-route';
    } else if (d.kind === 'switch' || (d.kind === 'l3switch' && !d.ipRouting)) {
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
      const r = hits[pkt.icmp.id % hits.length];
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
    if (out.ip === pkt.dst) {
      // To ourselves (e.g. ping our own address)
      this.events.push({ dev: d.name, id: pkt.icmp.id, type: pkt.icmp.type === 'echo' ? 'echo-reply' : pkt.icmp.type, from: pkt.dst, ttl: pkt.ttl });
      return 'sent';
    }
    void via;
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

let probeSeq = 1;
/** Send one ICMP echo from a device and run the network until quiet. */
export function probe(st: SimState, d: Device, dst: string, opts: { ttl?: number; src?: string; now?: number } = {}): PingEvent | undefined {
  const dp = new DataPlane(st, opts.now ?? Date.now());
  const id = (probeSeq = (probeSeq * 48271) % 2147483647);
  const r = dp.sendIp(d, { src: '', dst, ttl: opts.ttl ?? (d.kind === 'host' ? 128 : 255), icmp: { type: 'echo', id } });
  // The source address is the outgoing interface's (or the one asked for): fill it in on what was queued.
  fixSource(st, d, dp, dst, opts.src);
  if (r === 'no-route') return undefined;
  dp.run();
  return dp.events.find((e) => e.dev === d.name && e.id === id);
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
    else if (d.kind === 'switch' || (d.kind === 'l3switch' && !d.ipRouting)) src = l3.find((x) => d.defaultGateway && sameNet(d.defaultGateway, x.ip, x.mask))?.ip;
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
