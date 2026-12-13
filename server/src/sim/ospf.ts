// OSPFv2 and OSPFv3 for the simulator: interface selection, hellos (sent as real frames through the switches),
// neighbour states, a non-pre-emptive DR/BDR election, and SPF over the adjacencies that are FULL.
// Both versions share the engine; `fam` picks the config (d.ospf / d.ospf6, f.ospf / f.ospf6) and the addresses.
import { ipToInt, intToIp, maskToLen, network, sameNet, type Device, type Iface, type OspfConfig, type OspfIf, type OspfNbr, type OspfRoute, type SimState } from './model.js';
import { DataPlane, emitLog, isRouting6, l3Ifaces, l3Ifaces6, protoUp, timestamp, type OspfHello } from './net.js';
import { fmt6, net6 } from './v6.js';

export type Fam = 4 | 6;
export const cfgOf = (d: Device, fam: Fam = 4): OspfConfig | undefined => (fam === 4 ? d.ospf : d.ospf6);
export const ifOf = (f: Iface, fam: Fam = 4): OspfIf | undefined => (fam === 4 ? f.ospf : f.ospf6);
const ifSet = (f: Iface, fam: Fam): OspfIf => (fam === 4 ? (f.ospf ??= {}) : (f.ospf6 ??= {}));
const tag = (fam: Fam) => (fam === 4 ? 'OSPF' : 'OSPFv3');

export const ospfRouter = (d: Device, fam: Fam = 4) =>
  fam === 4 ? !!d.ospf && (d.kind === 'router' || (d.kind === 'l3switch' && d.ipRouting)) : !!d.ospf6 && isRouting6(d);

const ipLess = (a: string, b: string) => ipToInt(a) < ipToInt(b);
const wcHit = (ip: string, net: string, wc: string) => ((ipToInt(ip) & ~ipToInt(wc)) >>> 0) === ((ipToInt(net) & ~ipToInt(wc)) >>> 0);
const wcBits = (wc: string) => ipToInt(wc).toString(2).replace(/0/g, '').length;

export interface OspfIfView {
  f: Iface;
  ip: string;
  mask: string;
  area: string;
  passive: boolean;
  how: 'network' | 'interface';
  prefixes: { net: string; len: number }[]; // what this interface advertises
  type: 'BROADCAST' | 'POINT_TO_POINT' | 'LOOPBACK';
  cost: number;
  prio: number;
  hello: number;
  dead: number;
}

export const areaStr = (a: string) => (/^\d+$/.test(a) ? String(Number(a)) : a);

/** Default bandwidth in kbit/s, as IOS assumes it per interface type. */
export function bwOf(d: Device, f: Iface): number {
  if (f.bandwidth) return f.bandwidth;
  const base = f.kind === 'subif' ? f.name.split('.')[0] : f.name;
  if (f.kind === 'loop') return 8_000_000;
  if (f.kind === 'tunnel') return 100; // IOS GRE tunnels default to 100 kbit/s
  if (base.startsWith('FastEthernet')) return 100_000;
  if (base.startsWith('Ethernet')) return 10_000;
  void d;
  return 1_000_000;
}

export function ospfCost(d: Device, f: Iface, fam: Fam = 4): number {
  const x = ifOf(f, fam);
  if (x?.cost) return x.cost;
  if (f.kind === 'loop') return 1;
  const ref = (cfgOf(d, fam)?.refBw ?? 100) * 1000;
  return Math.max(1, Math.floor(ref / bwOf(d, f)));
}

export function isPassive(d: Device, f: Iface, fam: Fam = 4) {
  const o = cfgOf(d, fam)!;
  return o.passiveDefault ? !(o.activeIfs ?? []).includes(f.name) : o.passive.includes(f.name);
}

/** Interfaces running OSPF (address up; matched by a network statement or ip ospf <pid> area; ipv6 ospf <pid> area for OSPFv3). */
export function ospfIfaces(st: SimState, d: Device, upOnly = true, fam: Fam = 4): OspfIfView[] {
  const o = cfgOf(d, fam);
  if (!o || !ospfRouter(d, fam)) return [];
  const out: OspfIfView[] = [];
  const v6 = fam === 6 ? new Map(l3Ifaces6(st, d, false).map((x) => [x.iface, x])) : undefined;
  for (const f of d.ifaces) {
    if ((f.kind === 'phys' || f.kind === 'po') && f.switchport) continue;
    if (upOnly && !protoUp(st, d, f)) continue;
    const x = ifOf(f, fam);
    let area: string | undefined;
    let how: OspfIfView['how'] = 'network';
    let ip: string;
    let mask = '';
    let prefixes: OspfIfView['prefixes'];
    if (fam === 6) {
      const a6 = v6!.get(f);
      if (!a6 || x?.area === undefined || x.pid !== o.pid) continue;
      area = x.area;
      how = 'interface';
      ip = fmt6(a6.ll);
      prefixes = a6.addrs.map((a) => (f.kind === 'loop' ? { net: fmt6(a.a), len: 128 } : { net: fmt6(net6(a.a, a.len)), len: a.len }));
    } else {
      if (!f.ip || !f.mask) continue;
      if (x?.area !== undefined && x.pid === o.pid) {
        area = x.area;
        how = 'interface';
      } else {
        const hit = o.networks.filter((n) => wcHit(f.ip!, n.ip, n.wc)).sort((a, b) => wcBits(a.wc) - wcBits(b.wc))[0];
        area = hit?.area;
      }
      if (area === undefined) continue;
      ip = f.ip;
      mask = f.mask;
      prefixes = [f.kind === 'loop' ? { net: f.ip, len: 32 } : { net: network(f.ip, f.mask), len: maskToLen(f.mask) }];
    }
    const type = x?.net === 'point-to-point' || (f.kind === 'tunnel' && x?.net !== 'broadcast') ? 'POINT_TO_POINT' : f.kind === 'loop' ? 'LOOPBACK' : 'BROADCAST';
    const hello = x?.hello ?? 10;
    out.push({ f, ip, mask, area, passive: type === 'LOOPBACK' || isPassive(d, f, fam), how, prefixes, type, cost: ospfCost(d, f, fam), prio: x?.prio ?? 1, hello, dead: x?.dead ?? hello * 4 });
  }
  return out;
}

/** Router ID: router-id, else the highest loopback address, else the highest up interface address (IPv4, for both versions). */
export function chooseRid(st: SimState, d: Device, fam: Fam = 4): string | undefined {
  const o = cfgOf(d, fam);
  if (o?.rid) return o.rid;
  const l3 = l3Ifaces(st, d);
  const pick = (xs: string[]) => xs.sort((a, b) => ipToInt(b) - ipToInt(a))[0];
  return pick(l3.filter((x) => x.iface.kind === 'loop').map((x) => x.ip)) ?? pick(l3.map((x) => x.ip));
}

/** clear ip[v6] ospf process: drop neighbours, forget the election, pick the router ID again. */
export function clearOspf(st: SimState, d: Device, now: number, fam: Fam = 4) {
  const o = cfgOf(d, fam);
  if (!o) return;
  const T = tag(fam);
  for (const n of o.nbrs ?? []) if (n.state === 'FULL') emitLog(st, d.name, `*${timestamp(now)}: %${T}-5-ADJCHG: Process ${o.pid}, Nbr ${n.rid} on ${n.iface} from FULL to DOWN, Neighbor Down: Interface down or detached`);
  o.nbrs = [];
  o.ridActive = undefined;
  for (const f of d.ifaces) {
    const x = ifOf(f, fam);
    if (x) x.dr = x.bdr = x.since = undefined;
  }
  // the neighbours see this router go down too
  const mine = new Set(ospfIfaces(st, d, false, fam).map((v) => v.ip));
  for (const x of Object.values(st.devices)) {
    const xo = cfgOf(x, fam);
    if (x === d || !xo?.nbrs) continue;
    for (const n of xo.nbrs) {
      if (!mine.has(n.ip)) continue;
      if (n.state === 'FULL') emitLog(st, x.name, `*${timestamp(now)}: %${T}-5-ADJCHG: Process ${xo.pid}, Nbr ${n.rid} on ${n.iface} from FULL to DOWN, Neighbor Down: Dead timer expired`);
      n.state = 'INIT';
    }
  }
}

interface Member { d: Device; v: OspfIfView; rid: string; x: OspfIf }
type Heard = Map<string, OspfHello[]>; // "dev|iface" -> hellos accepted there

function sendHellos(st: SimState, views: Map<string, OspfIfView[]>, now: number, fam: Fam): Heard {
  const dp = new DataPlane(st, now);
  for (const d of Object.values(st.devices)) {
    const rid = cfgOf(d, fam)?.ridActive;
    if (!rid) continue;
    for (const v of views.get(d.name) ?? []) {
      if (v.passive) continue;
      dp.ospfHello(d, v.f, { dev: d.name, iface: v.f.name, rid, ip: v.ip, mask: v.mask, area: v.area, hello: v.hello, dead: v.dead, prio: v.prio, type: v.type, v6: fam === 6 || undefined });
    }
  }
  dp.run();
  const heard: Heard = new Map();
  const warnings = new Map<string, string[]>();
  const T = tag(fam);
  for (const { dev, iface, h } of dp.hellos) {
    if (!!h.v6 !== (fam === 6)) continue;
    const d = st.devices[dev];
    const o = cfgOf(d, fam);
    const v = (views.get(dev) ?? []).find((x) => x.f.name === iface);
    if (!o || !v || v.passive || h.dev === dev) continue;
    const once = (key: string, line: string) => {
      warnings.set(dev, [...(warnings.get(dev) ?? []), key]);
      if (!(o.warned ?? []).includes(key)) emitLog(st, dev, `*${timestamp(now)}: ${line}`);
    };
    if (h.rid === o.ridActive) {
      once(`ospf-dup|${h.rid}|${h.ip}`, fam === 4 ? `%OSPF-4-DUP_RTRID_NBR: OSPF detected duplicate router-id ${h.rid} from ${h.ip} on interface ${iface}` : `%OSPFv3-4-DUP_RTRID_NBR: OSPFv3 detected duplicate router-id ${h.rid} from ${h.ip} on interface ${iface}`);
      continue;
    }
    if (h.area !== v.area) {
      once(`ospf-area|${h.ip}|${h.area}|${v.area}`, `%${T}-4-ERRRCV: Received invalid packet: mismatched area ID from backbone area from ${h.ip}, ${iface}`);
      continue;
    }
    if (fam === 4 && (!sameNet(h.ip, v.ip, v.mask) || (v.type === 'BROADCAST' && h.mask !== v.mask))) continue;
    if (h.hello !== v.hello || h.dead !== v.dead) continue;
    if ((h.type === 'POINT_TO_POINT') !== (v.type === 'POINT_TO_POINT')) continue;
    const k = `${dev}|${iface}`;
    heard.set(k, [...(heard.get(k) ?? []), h]);
  }
  for (const d of Object.values(st.devices)) {
    const o = cfgOf(d, fam);
    if (o) o.warned = warnings.get(d.name);
  }
  return heard;
}

/** Recompute neighbours, DR/BDR and routes for every OSPF router (both versions). Called after each command. */
export function ospfUpdate(st: SimState, now = Date.now()) {
  runOspf(st, now, 4);
  runOspf(st, now, 6);
}

function runOspf(st: SimState, now: number, fam: Fam) {
  const routers = Object.values(st.devices).filter((d) => ospfRouter(d, fam));
  for (const d of Object.values(st.devices)) {
    const o = cfgOf(d, fam);
    if (o && !ospfRouter(d, fam)) o.nbrs = o.routes = undefined;
  }
  if (!routers.length) return;
  const T = tag(fam);
  const views = new Map<string, OspfIfView[]>();
  for (const d of routers) {
    const o = cfgOf(d, fam)!;
    if (!o.ridActive) o.ridActive = chooseRid(st, d, fam);
    const vs = o.ridActive ? ospfIfaces(st, d, true, fam) : [];
    views.set(d.name, vs);
    // the wait timer starts when OSPF comes up on an interface; going down forgets the election
    for (const f of d.ifaces) {
      const on = vs.find((v) => v.f === f);
      const x = ifOf(f, fam);
      if (on && !on.passive && on.type !== 'LOOPBACK') ifSet(f, fam).since ??= now;
      else if (x) x.dr = x.bdr = x.since = undefined;
    }
  }
  const heard = sendHellos(st, views, now, fam);
  const hears = (dev: string, iface: string, rid: string) => (heard.get(`${dev}|${iface}`) ?? []).some((h) => h.rid === rid);

  // two-way neighbours per interface, then segments (connected through two-way neighbours) for the election
  const twoWay = new Map<string, OspfHello[]>();
  for (const d of routers) {
    for (const v of views.get(d.name)!) {
      const k = `${d.name}|${v.f.name}`;
      twoWay.set(k, (heard.get(k) ?? []).filter((h) => hears(h.dev, h.iface, cfgOf(d, fam)!.ridActive!)));
    }
  }
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    const p = parent.get(k) ?? k;
    if (p === k) return k;
    const r = find(p);
    parent.set(k, r);
    return r;
  };
  const members = new Map<string, Member>();
  for (const d of routers) {
    for (const v of views.get(d.name)!) {
      if (v.passive || v.type !== 'BROADCAST') continue;
      const k = `${d.name}|${v.f.name}`;
      members.set(k, { d, v, rid: cfgOf(d, fam)!.ridActive!, x: ifSet(v.f, fam) });
      for (const h of twoWay.get(k)!) {
        const a = find(k);
        const b = find(`${h.dev}|${h.iface}`);
        if (a !== b) parent.set(a, b);
      }
    }
  }
  const segs = new Map<string, Member[]>();
  for (const [k, m] of members) segs.set(find(k), [...(segs.get(find(k)) ?? []), m]);
  for (const ms of segs.values()) elect(ms, now);

  // neighbour tables and adjacency log lines
  for (const d of routers) {
    const o = cfgOf(d, fam)!;
    const old = o.nbrs ?? [];
    const nbrs: OspfNbr[] = [];
    for (const v of views.get(d.name)!) {
      const k = `${d.name}|${v.f.name}`;
      const x = ifOf(v.f, fam);
      for (const h of heard.get(k) ?? []) {
        const two = (twoWay.get(k) ?? []).includes(h);
        let role: OspfNbr['role'] = '-';
        let state: OspfNbr['state'] = two ? 'FULL' : 'INIT';
        if (v.type === 'BROADCAST') {
          const dr = x?.dr;
          const bdr = x?.bdr;
          role = h.rid === dr ? 'DR' : h.rid === bdr ? 'BDR' : 'DROTHER';
          if (two && !dr) state = '2WAY';
          else if (two) {
            const me = o.ridActive;
            state = me === dr || me === bdr || role !== 'DROTHER' ? 'FULL' : '2WAY';
          }
        }
        const prev = old.find((n) => n.rid === h.rid && n.iface === v.f.name);
        nbrs.push({ rid: h.rid, ip: h.ip, iface: v.f.name, peerIf: h.iface, prio: h.prio, state, role, at: prev?.state === state ? prev.at : now });
      }
    }
    for (const n of nbrs) {
      const prev = old.find((x) => x.rid === n.rid && x.iface === n.iface);
      if (n.state === 'FULL' && prev?.state !== 'FULL') emitLog(st, d.name, `*${timestamp(now)}: %${T}-5-ADJCHG: Process ${o.pid}, Nbr ${n.rid} on ${n.iface} from LOADING to FULL, Loading Done`);
    }
    for (const p of old) {
      if (p.state !== 'FULL' || nbrs.some((n) => n.rid === p.rid && n.iface === p.iface && n.state === 'FULL')) continue;
      const up = views.get(d.name)!.some((v) => v.f.name === p.iface);
      emitLog(st, d.name, `*${timestamp(now)}: %${T}-5-ADJCHG: Process ${o.pid}, Nbr ${p.rid} on ${p.iface} from FULL to DOWN, Neighbor Down: ${up ? 'Dead timer expired' : 'Interface down or detached'}`);
    }
    o.nbrs = nbrs;
  }
  for (const d of routers) cfgOf(d, fam)!.routes = spf(st, d, routers, views, fam);
}

/** DR/BDR election on one broadcast segment. Not pre-emptive: an existing DR and BDR keep their roles. */
function elect(ms: Member[], now: number) {
  const better = (a: Member, b: Member) => a.v.prio > b.v.prio || (a.v.prio === b.v.prio && ipLess(b.rid, a.rid));
  const elig = ms.filter((m) => m.v.prio > 0).sort((a, b) => (better(a, b) ? -1 : 1));
  const est = ms.filter((m) => m.x.dr);
  let dr: string | undefined;
  let bdr: string | undefined;
  const live = (rid?: string) => ms.find((m) => m.rid === rid && m.v.prio > 0);
  if (est.length) {
    // the view most members already agree on
    const votes = new Map<string, number>();
    for (const m of est) votes.set(`${m.x.dr}|${m.x.bdr ?? ''}`, (votes.get(`${m.x.dr}|${m.x.bdr ?? ''}`) ?? 0) + 1);
    const top = [...votes].sort((a, b) => b[1] - a[1])[0][0].split('|');
    dr = top[0];
    bdr = top[1] || undefined;
    const drM = live(dr);
    if (!drM || !drM.x.dr) {
      // the DR left (or restarted): the BDR takes over and a new BDR is elected
      dr = live(bdr)?.x.dr ? bdr : undefined;
      bdr = undefined;
    }
    if (bdr && !live(bdr)) bdr = undefined;
    if (!dr) dr = elig[0]?.rid;
    if (!bdr) bdr = elig.find((m) => m.rid !== dr)?.rid;
  } else if (ms.length === 1 && now - (ms[0].x.since ?? now) < 40_000) {
    dr = bdr = undefined; // WAITING: a lone router waits 40 s for others before electing itself
  } else {
    dr = elig[0]?.rid;
    bdr = elig[1]?.rid;
  }
  for (const m of ms) Object.assign(m.x, { dr, bdr });
}

/** Shortest paths from one router over FULL adjacencies; returns the OSPF routes it would install. */
function spf(st: SimState, self: Device, routers: Device[], views: Map<string, OspfIfView[]>, fam: Fam): OspfRoute[] {
  type Node = string; // R:<rid> or N:<dr rid>|<dr interface on the segment>
  type Via = { ip?: string; iface: string; peerIp?: string };
  const edges = new Map<Node, { to: Node; cost: number; via?: Via }[]>();
  const prefixes: { at: Node; net: string; len: number; cost: number; area: string; adv: string }[] = [];
  const add = (a: Node, e: { to: Node; cost: number; via?: Via }) => edges.set(a, [...(edges.get(a) ?? []), e]);
  for (const d of routers) {
    const o = cfgOf(d, fam)!;
    if (!o.ridActive) continue;
    const me: Node = `R:${o.ridActive}`;
    for (const v of views.get(d.name)!) {
      const full = (o.nbrs ?? []).filter((n) => n.iface === v.f.name && n.state === 'FULL');
      const x = ifOf(v.f, fam);
      if (v.type === 'LOOPBACK') {
        for (const p of v.prefixes) prefixes.push({ at: me, net: p.net, len: p.len, cost: v.cost, area: v.area, adv: o.ridActive });
        continue;
      }
      if (v.type === 'BROADCAST' && full.length && x?.dr) {
        // the transit network is named after the DR's interface (link-local addresses repeat across a router's interfaces)
        const drIf = x.dr === o.ridActive ? v.f.name : ((o.nbrs ?? []).find((n) => n.iface === v.f.name && n.rid === x.dr)?.peerIf ?? v.f.name);
        const n: Node = `N:${x.dr}|${drIf}`;
        add(me, { to: n, cost: v.cost, via: { iface: v.f.name } });
        add(n, { to: me, cost: 0, via: { iface: v.f.name, peerIp: v.ip } });
        for (const p of v.prefixes) prefixes.push({ at: n, net: p.net, len: p.len, cost: 0, area: v.area, adv: x.dr });
        continue;
      }
      if (v.type === 'POINT_TO_POINT' && full.length) {
        for (const nb of full) add(me, { to: `R:${nb.rid}`, cost: v.cost, via: { ip: nb.ip, iface: v.f.name } });
      }
      for (const p of v.prefixes) prefixes.push({ at: me, net: p.net, len: p.len, cost: v.cost, area: v.area, adv: o.ridActive });
    }
  }
  // Dijkstra with first hops (ECMP)
  const so = cfgOf(self, fam)!;
  const src: Node = `R:${so.ridActive}`;
  const dist = new Map<Node, number>([[src, 0]]);
  const fh = new Map<Node, { ip?: string; iface: string }[]>([[src, []]]);
  const done = new Set<Node>();
  for (;;) {
    let u: Node | undefined;
    for (const [n, c] of dist) if (!done.has(n) && (u === undefined || c < dist.get(u)!)) u = n;
    if (u === undefined) break;
    done.add(u);
    for (const e of edges.get(u) ?? []) {
      // a router is only reachable through a transit network if it is attached there too
      const c = dist.get(u)! + e.cost;
      let hops: { ip?: string; iface: string }[];
      if (u === src) hops = [{ ip: e.via?.ip, iface: e.via!.iface }];
      else if (u.startsWith('N:') && (fh.get(u) ?? []).some((h) => h.ip === undefined)) {
        const mine = fh.get(u)!.find((h) => h.ip === undefined)!;
        hops = [{ ip: e.via?.peerIp, iface: mine.iface }];
      } else hops = fh.get(u) ?? [];
      const cur = dist.get(e.to);
      if (cur === undefined || c < cur) {
        dist.set(e.to, c);
        fh.set(e.to, [...hops]);
      } else if (c === cur) {
        const list = fh.get(e.to)!;
        for (const h of hops) if (!list.some((x) => x.ip === h.ip && x.iface === h.iface)) list.push(h);
      }
    }
  }
  const myAreas = new Set(views.get(self.name)!.map((v) => v.area));
  const connected = new Set(
    fam === 4
      ? l3Ifaces(st, self).map((x) => `${network(x.ip, x.mask)}/${maskToLen(x.mask)}`)
      : l3Ifaces6(st, self).flatMap((x) => x.addrs.map((a) => `${fmt6(net6(a.a, a.len))}/${a.len}`)),
  );
  const ridOf = (ip: string, iface: string) => (so.nbrs ?? []).find((n) => n.ip === ip && n.iface === iface)?.rid ?? ip;
  const maxPaths = so.maxPaths ?? 4;
  const best = new Map<string, OspfRoute>();
  for (const p of prefixes) {
    const at = dist.get(p.at);
    if (at === undefined || p.at === src) continue;
    if (connected.has(`${p.net}/${p.len}`)) continue;
    const hops = (fh.get(p.at) ?? []).filter((h) => h.ip);
    if (!hops.length) continue;
    const cost = at + p.cost;
    const key = `${p.net}/${p.len}`;
    const cur = best.get(key);
    const kind: OspfRoute['kind'] = myAreas.has(p.area) ? 'O' : 'IA';
    const nhs = hops.map((h) => ({ ip: h.ip!, iface: h.iface, from: ridOf(h.ip!, h.iface) }));
    if (!cur || cost < cur.cost) best.set(key, { net: p.net, len: p.len, cost, kind, adv: p.adv, nhs });
    else if (cost === cur.cost) for (const h of nhs) if (!cur.nhs.some((x) => x.ip === h.ip)) cur.nhs.push(h);
  }
  // default-information originate: an E2 default (metric 1) towards the closest originator
  let dflt: OspfRoute | undefined;
  for (const d of routers) {
    const o = cfgOf(d, fam)!;
    if (d === self || !o.defaultOrig || !o.ridActive) continue;
    const has = o.defaultOrig === 'always' || (fam === 4 ? d.routes.some((r) => r.net === '0.0.0.0' && r.mask === '0.0.0.0') : (d.routes6 ?? []).some((r) => r.len === 0));
    const at = dist.get(`R:${o.ridActive}`);
    if (!has || at === undefined) continue;
    const hops = (fh.get(`R:${o.ridActive}`) ?? []).filter((h) => h.ip).map((h) => ({ ip: h.ip!, iface: h.iface, from: o.ridActive! }));
    if (!hops.length) continue;
    if (!dflt || at < dflt.cost) dflt = { net: fam === 4 ? '0.0.0.0' : '::', len: 0, cost: at, kind: 'E2', adv: o.ridActive, nhs: hops };
  }
  const routes = [...best.values()].map((r) => ({ ...r, nhs: r.nhs.slice(0, maxPaths) }));
  if (dflt) routes.push({ ...dflt, nhs: dflt.nhs.slice(0, maxPaths) });
  return routes;
}

export { intToIp };
