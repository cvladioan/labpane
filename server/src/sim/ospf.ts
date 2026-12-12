// OSPFv2 for the simulator: interface selection, hellos (sent as real frames through the switches),
// neighbour states, a non-pre-emptive DR/BDR election, and SPF over the adjacencies that are FULL.
import { ipToInt, intToIp, maskToLen, network, sameNet, type Device, type Iface, type OspfNbr, type OspfRoute, type SimState } from './model.js';
import { DataPlane, emitLog, l3Ifaces, protoUp, timestamp, type OspfHello } from './net.js';

export const ospfRouter = (d: Device) => !!d.ospf && (d.kind === 'router' || (d.kind === 'l3switch' && d.ipRouting));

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
  if (base.startsWith('FastEthernet')) return 100_000;
  if (base.startsWith('Ethernet')) return 10_000;
  void d;
  return 1_000_000;
}

export function ospfCost(d: Device, f: Iface): number {
  if (f.ospf?.cost) return f.ospf.cost;
  if (f.kind === 'loop') return 1;
  const ref = (d.ospf?.refBw ?? 100) * 1000;
  return Math.max(1, Math.floor(ref / bwOf(d, f)));
}

export function isPassive(d: Device, f: Iface) {
  const o = d.ospf!;
  return o.passiveDefault ? !(o.activeIfs ?? []).includes(f.name) : o.passive.includes(f.name);
}

/** Interfaces running OSPF (address up; matched by a network statement or ip ospf <pid> area). */
export function ospfIfaces(st: SimState, d: Device, upOnly = true): OspfIfView[] {
  const o = d.ospf;
  if (!o || !ospfRouter(d)) return [];
  const out: OspfIfView[] = [];
  for (const f of d.ifaces) {
    if (!f.ip || !f.mask) continue;
    if ((f.kind === 'phys' || f.kind === 'po') && f.switchport) continue;
    if (upOnly && !protoUp(st, d, f)) continue;
    let area: string | undefined;
    let how: OspfIfView['how'] = 'network';
    if (f.ospf?.area !== undefined && f.ospf.pid === o.pid) {
      area = f.ospf.area;
      how = 'interface';
    } else {
      const hit = o.networks.filter((n) => wcHit(f.ip!, n.ip, n.wc)).sort((a, b) => wcBits(a.wc) - wcBits(b.wc))[0];
      area = hit?.area;
    }
    if (area === undefined) continue;
    const type = f.ospf?.net === 'point-to-point' ? 'POINT_TO_POINT' : f.kind === 'loop' ? 'LOOPBACK' : 'BROADCAST';
    const hello = f.ospf?.hello ?? 10;
    out.push({ f, ip: f.ip, mask: f.mask, area, passive: type === 'LOOPBACK' || isPassive(d, f), how, type, cost: ospfCost(d, f), prio: f.ospf?.prio ?? 1, hello, dead: f.ospf?.dead ?? hello * 4 });
  }
  return out;
}

/** Router ID: router-id, else the highest loopback address, else the highest up interface address. */
export function chooseRid(st: SimState, d: Device): string | undefined {
  if (d.ospf?.rid) return d.ospf.rid;
  const l3 = l3Ifaces(st, d);
  const pick = (xs: string[]) => xs.sort((a, b) => ipToInt(b) - ipToInt(a))[0];
  return pick(l3.filter((x) => x.iface.kind === 'loop').map((x) => x.ip)) ?? pick(l3.map((x) => x.ip));
}

/** clear ip ospf process: drop neighbours, forget the election, pick the router ID again. */
export function clearOspf(st: SimState, d: Device, now: number) {
  const o = d.ospf;
  if (!o) return;
  for (const n of o.nbrs ?? []) if (n.state === 'FULL') emitLog(st, d.name, `*${timestamp(now)}: %OSPF-5-ADJCHG: Process ${o.pid}, Nbr ${n.rid} on ${n.iface} from FULL to DOWN, Neighbor Down: Interface down or detached`);
  o.nbrs = [];
  o.ridActive = undefined;
  for (const f of d.ifaces) if (f.ospf) f.ospf.dr = f.ospf.bdr = f.ospf.since = undefined;
  // the neighbours see this router go down too
  for (const x of Object.values(st.devices)) {
    if (x === d || !x.ospf?.nbrs) continue;
    for (const n of x.ospf.nbrs) {
      if (!d.ifaces.some((f) => f.ip === n.ip)) continue;
      if (n.state === 'FULL') emitLog(st, x.name, `*${timestamp(now)}: %OSPF-5-ADJCHG: Process ${x.ospf.pid}, Nbr ${n.rid} on ${n.iface} from FULL to DOWN, Neighbor Down: Dead timer expired`);
      n.state = 'INIT';
    }
  }
}

interface Member { d: Device; v: OspfIfView; rid: string }
type Heard = Map<string, OspfHello[]>; // "dev|iface" -> hellos accepted there

function sendHellos(st: SimState, views: Map<string, OspfIfView[]>, now: number): Heard {
  const dp = new DataPlane(st, now);
  for (const d of Object.values(st.devices)) {
    const rid = d.ospf?.ridActive;
    if (!rid) continue;
    for (const v of views.get(d.name) ?? []) {
      if (v.passive) continue;
      dp.ospfHello(d, v.f, { dev: d.name, iface: v.f.name, rid, ip: v.ip, mask: v.mask, area: v.area, hello: v.hello, dead: v.dead, prio: v.prio, type: v.type });
    }
  }
  dp.run();
  const heard: Heard = new Map();
  const warnings = new Map<string, string[]>();
  for (const { dev, iface, h } of dp.hellos) {
    const d = st.devices[dev];
    const v = (views.get(dev) ?? []).find((x) => x.f.name === iface);
    if (!v || v.passive || h.dev === dev) continue;
    const once = (key: string, line: string) => {
      warnings.set(dev, [...(warnings.get(dev) ?? []), key]);
      if (!(d.ospf!.warned ?? []).includes(key)) emitLog(st, dev, `*${timestamp(now)}: ${line}`);
    };
    if (h.rid === d.ospf!.ridActive) {
      once(`ospf-dup|${h.rid}|${h.ip}`, `%OSPF-4-DUP_RTRID_NBR: OSPF detected duplicate router-id ${h.rid} from ${h.ip} on interface ${iface}`);
      continue;
    }
    if (h.area !== v.area) {
      once(`ospf-area|${h.ip}|${h.area}|${v.area}`, `%OSPF-4-ERRRCV: Received invalid packet: mismatched area ID from backbone area from ${h.ip}, ${iface}`);
      continue;
    }
    if (!sameNet(h.ip, v.ip, v.mask) || (v.type === 'BROADCAST' && h.mask !== v.mask)) continue;
    if (h.hello !== v.hello || h.dead !== v.dead) continue;
    if ((h.type === 'POINT_TO_POINT') !== (v.type === 'POINT_TO_POINT')) continue;
    const k = `${dev}|${iface}`;
    heard.set(k, [...(heard.get(k) ?? []), h]);
  }
  for (const d of Object.values(st.devices)) if (d.ospf) d.ospf.warned = warnings.get(d.name);
  return heard;
}

/** Recompute neighbours, DR/BDR and routes for every OSPF router. Called after each command. */
export function ospfUpdate(st: SimState, now = Date.now()) {
  const routers = Object.values(st.devices).filter(ospfRouter);
  for (const d of Object.values(st.devices)) if (d.ospf && !ospfRouter(d)) d.ospf.nbrs = d.ospf.routes = undefined;
  if (!routers.length) return;
  const views = new Map<string, OspfIfView[]>();
  for (const d of routers) {
    const o = d.ospf!;
    if (!o.ridActive) o.ridActive = chooseRid(st, d);
    const vs = o.ridActive ? ospfIfaces(st, d) : [];
    views.set(d.name, vs);
    // the wait timer starts when OSPF comes up on an interface; going down forgets the election
    for (const f of d.ifaces) {
      const on = vs.find((v) => v.f === f);
      if (on && !on.passive && on.type !== 'LOOPBACK') {
        const x = (f.ospf ??= {});
        x.since ??= now;
      } else if (f.ospf) f.ospf.dr = f.ospf.bdr = f.ospf.since = undefined;
    }
  }
  const heard = sendHellos(st, views, now);
  const hears = (dev: string, iface: string, rid: string) => (heard.get(`${dev}|${iface}`) ?? []).some((h) => h.rid === rid);

  // two-way neighbours per interface, then segments (connected through two-way neighbours) for the election
  const twoWay = new Map<string, OspfHello[]>();
  for (const d of routers) {
    for (const v of views.get(d.name)!) {
      const k = `${d.name}|${v.f.name}`;
      twoWay.set(k, (heard.get(k) ?? []).filter((h) => hears(h.dev, h.iface, d.ospf!.ridActive!)));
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
      members.set(k, { d, v, rid: d.ospf!.ridActive! });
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
    const o = d.ospf!;
    const old = o.nbrs ?? [];
    const nbrs: OspfNbr[] = [];
    for (const v of views.get(d.name)!) {
      const k = `${d.name}|${v.f.name}`;
      for (const h of heard.get(k) ?? []) {
        const two = (twoWay.get(k) ?? []).includes(h);
        const peerIf = st.devices[h.dev].ifaces.find((f) => f.name === h.iface)!;
        let role: OspfNbr['role'] = '-';
        let state: OspfNbr['state'] = two ? 'FULL' : 'INIT';
        if (v.type === 'BROADCAST') {
          const dr = v.f.ospf?.dr;
          const bdr = v.f.ospf?.bdr;
          role = h.rid === dr ? 'DR' : h.rid === bdr ? 'BDR' : 'DROTHER';
          if (two && !dr) state = '2WAY';
          else if (two) {
            const me = o.ridActive;
            state = me === dr || me === bdr || role !== 'DROTHER' ? 'FULL' : '2WAY';
          }
        }
        void peerIf;
        const prev = old.find((n) => n.rid === h.rid && n.iface === v.f.name);
        nbrs.push({ rid: h.rid, ip: h.ip, iface: v.f.name, prio: h.prio, state, role, at: prev?.state === state ? prev.at : now });
      }
    }
    for (const n of nbrs) {
      const prev = old.find((x) => x.rid === n.rid && x.iface === n.iface);
      if (n.state === 'FULL' && prev?.state !== 'FULL') emitLog(st, d.name, `*${timestamp(now)}: %OSPF-5-ADJCHG: Process ${o.pid}, Nbr ${n.rid} on ${n.iface} from LOADING to FULL, Loading Done`);
    }
    for (const p of old) {
      if (p.state !== 'FULL' || nbrs.some((n) => n.rid === p.rid && n.iface === p.iface && n.state === 'FULL')) continue;
      const up = views.get(d.name)!.some((v) => v.f.name === p.iface);
      emitLog(st, d.name, `*${timestamp(now)}: %OSPF-5-ADJCHG: Process ${o.pid}, Nbr ${p.rid} on ${p.iface} from FULL to DOWN, Neighbor Down: ${up ? 'Dead timer expired' : 'Interface down or detached'}`);
    }
    o.nbrs = nbrs;
  }
  for (const d of routers) d.ospf!.routes = spf(st, d, routers, views);
}

/** DR/BDR election on one broadcast segment. Not pre-emptive: an existing DR and BDR keep their roles. */
function elect(ms: Member[], now: number) {
  const better = (a: Member, b: Member) => a.v.prio > b.v.prio || (a.v.prio === b.v.prio && ipLess(b.rid, a.rid));
  const elig = ms.filter((m) => m.v.prio > 0).sort((a, b) => (better(a, b) ? -1 : 1));
  const est = ms.filter((m) => m.v.f.ospf?.dr);
  let dr: string | undefined;
  let bdr: string | undefined;
  const live = (rid?: string) => ms.find((m) => m.rid === rid && m.v.prio > 0);
  if (est.length) {
    // the view most members already agree on
    const votes = new Map<string, number>();
    for (const m of est) votes.set(`${m.v.f.ospf!.dr}|${m.v.f.ospf!.bdr ?? ''}`, (votes.get(`${m.v.f.ospf!.dr}|${m.v.f.ospf!.bdr ?? ''}`) ?? 0) + 1);
    const top = [...votes].sort((a, b) => b[1] - a[1])[0][0].split('|');
    dr = top[0];
    bdr = top[1] || undefined;
    const drM = live(dr);
    if (!drM || !drM.v.f.ospf?.dr) {
      // the DR left (or restarted): the BDR takes over and a new BDR is elected
      dr = live(bdr)?.v.f.ospf?.dr ? bdr : undefined;
      bdr = undefined;
    }
    if (bdr && !live(bdr)) bdr = undefined;
    if (!dr) dr = elig[0]?.rid;
    if (!bdr) bdr = elig.find((m) => m.rid !== dr)?.rid;
  } else if (ms.length === 1 && now - (ms[0].v.f.ospf?.since ?? now) < 40_000) {
    dr = bdr = undefined; // WAITING: a lone router waits 40 s for others before electing itself
  } else {
    dr = elig[0]?.rid;
    bdr = elig[1]?.rid;
  }
  for (const m of ms) Object.assign((m.v.f.ospf ??= {}), { dr, bdr });
}

/** Shortest paths from one router over FULL adjacencies; returns the OSPF routes it would install. */
function spf(st: SimState, self: Device, routers: Device[], views: Map<string, OspfIfView[]>): OspfRoute[] {
  type Node = string; // R:<rid> or N:<dr ip>
  const edges = new Map<Node, { to: Node; cost: number; via?: { ip?: string; iface: string; peerIp?: string } }[]>();
  const prefixes: { at: Node; net: string; len: number; cost: number; area: string; adv: string }[] = [];
  const add = (a: Node, e: { to: Node; cost: number; via?: { ip?: string; iface: string; peerIp?: string } }) => edges.set(a, [...(edges.get(a) ?? []), e]);
  const byRid = new Map(routers.filter((r) => r.ospf?.ridActive).map((r) => [r.ospf!.ridActive!, r]));
  for (const d of routers) {
    const o = d.ospf!;
    if (!o.ridActive) continue;
    const me: Node = `R:${o.ridActive}`;
    for (const v of views.get(d.name)!) {
      const full = (o.nbrs ?? []).filter((n) => n.iface === v.f.name && n.state === 'FULL');
      const net = network(v.ip, v.mask);
      const len = maskToLen(v.mask);
      if (v.type === 'LOOPBACK') {
        prefixes.push({ at: me, net: v.ip, len: 32, cost: v.cost, area: v.area, adv: o.ridActive });
        continue;
      }
      if (v.type === 'BROADCAST' && full.length && v.f.ospf?.dr) {
        const drR = byRid.get(v.f.ospf.dr);
        const drIp = drR?.ifaces.find((f) => f.ip && sameNet(f.ip, v.ip, v.mask))?.ip ?? v.ip;
        const n: Node = `N:${drIp}`;
        add(me, { to: n, cost: v.cost, via: { iface: v.f.name } });
        add(n, { to: me, cost: 0, via: { iface: v.f.name, peerIp: v.ip } });
        prefixes.push({ at: n, net, len, cost: 0, area: v.area, adv: v.f.ospf.dr });
        continue;
      }
      if (v.type === 'POINT_TO_POINT' && full.length) {
        for (const nb of full) add(me, { to: `R:${nb.rid}`, cost: v.cost, via: { ip: nb.ip, iface: v.f.name } });
      }
      prefixes.push({ at: me, net, len, cost: v.cost, area: v.area, adv: o.ridActive });
    }
  }
  // Dijkstra with first hops (ECMP)
  const src: Node = `R:${self.ospf!.ridActive}`;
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
  const connected = l3Ifaces(st, self);
  const maxPaths = self.ospf!.maxPaths ?? 4;
  const best = new Map<string, OspfRoute>();
  for (const p of prefixes) {
    const at = dist.get(p.at);
    if (at === undefined || p.at === src) continue;
    if (connected.some((x) => network(x.ip, x.mask) === p.net && maskToLen(x.mask) === p.len)) continue;
    const hops = (fh.get(p.at) ?? []).filter((h) => h.ip);
    if (!hops.length) continue;
    const cost = at + p.cost;
    const key = `${p.net}/${p.len}`;
    const cur = best.get(key);
    const kind: OspfRoute['kind'] = myAreas.has(p.area) ? 'O' : 'IA';
    const nhs = hops.map((h) => ({ ip: h.ip!, iface: h.iface, from: ridOfIp(routers, h.ip!) }));
    if (!cur || cost < cur.cost) best.set(key, { net: p.net, len: p.len, cost, kind, adv: p.adv, nhs });
    else if (cost === cur.cost) for (const h of nhs) if (!cur.nhs.some((x) => x.ip === h.ip)) cur.nhs.push(h);
  }
  // default-information originate: an E2 default (metric 1) towards the closest originator
  let dflt: OspfRoute | undefined;
  for (const d of routers) {
    const o = d.ospf!;
    if (d === self || !o.defaultOrig || !o.ridActive) continue;
    const has = o.defaultOrig === 'always' || d.routes.some((r) => r.net === '0.0.0.0' && r.mask === '0.0.0.0');
    const at = dist.get(`R:${o.ridActive}`);
    if (!has || at === undefined) continue;
    const hops = (fh.get(`R:${o.ridActive}`) ?? []).filter((h) => h.ip).map((h) => ({ ip: h.ip!, iface: h.iface, from: o.ridActive! }));
    if (!hops.length) continue;
    if (!dflt || at < dflt.cost) dflt = { net: '0.0.0.0', len: 0, cost: at, kind: 'E2', adv: o.ridActive, nhs: hops };
  }
  const routes = [...best.values()].map((r) => ({ ...r, nhs: r.nhs.slice(0, maxPaths) }));
  if (dflt) routes.push({ ...dflt, nhs: dflt.nhs.slice(0, maxPaths) });
  return routes;
}

function ridOfIp(routers: Device[], ip: string) {
  return routers.find((r) => r.ifaces.some((f) => f.ip === ip))?.ospf?.ridActive ?? ip;
}

export { intToIp };
