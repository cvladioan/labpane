// Packet walk: records what every device does with a packet while the data plane runs, as a
// step-by-step trace for the Topology tab (the same shape the tutor's hand-made traces use).
// Each step is one device sending one frame over one link, with the frame's headers and the
// decisions that led to it (which table, which entry, what was learned on the way).

import type { HeaderFields, Hop, TableUpdate } from '../types.js';

/** What the recorder needs to know about a frame; kept loose so net.ts types stay private. */
export interface TraceFrame {
  src: string;
  dst: string;
  vlan?: number;
  arp?: { op: 'req' | 'rep'; sip: string; smac: string; tip: string; tmac: string };
  ip?: {
    src: string;
    dst: string;
    ttl: number;
    proto: string;
    icmp?: { type: string; code?: number };
    l4?: { sport: number; dport: number; flags?: string };
    dns?: { q: string; a?: string };
    dhcp?: { op: string };
    gre?: { inner?: TraceFrame['ip'] };
  };
  ip6?: unknown;
  ospf?: unknown;
}

export interface WalkHop extends Hop {
  end?: 'delivered' | 'dropped' | 'ignored';
}

interface Ctx {
  dev: string;
  ingress?: string;
  from?: number; // index of the hop that sent the frame being handled
  notes: string[];
  decided?: { table: string; entry: string };
  updates: TableUpdate[];
  sent: number[]; // hops this context produced
  end?: WalkHop['end'];
  group: number;
}

type Raw = WalkHop & { frame?: TraceFrame; from?: number; group: number; ignoredCopy?: boolean };

const MAX_STEPS = 200;

export class Recorder {
  private raw: Raw[] = [];
  private cur?: Ctx;
  private groups = 0;
  constructor(private linkOf: (devA: string, ifA: string, devB: string, ifB: string) => string | undefined) {}

  /** A frame arrives at a device: what follows is that device's handling of it. */
  begin(dev: string, ingress: string, from?: number) {
    this.end();
    this.cur = { dev, ingress, from, notes: [], updates: [], sent: [], group: ++this.groups };
  }

  private ctx(dev: string): Ctx {
    if (!this.cur || this.cur.dev !== dev) {
      // A device that starts something on its own (the source of the walk, or a packet sent
      // from inside another device's handling, such as an ICMP error): a context of its own.
      if (this.cur && this.cur.dev !== dev) this.end();
      this.cur = { dev, notes: [], updates: [], sent: [], group: ++this.groups };
    }
    return this.cur;
  }

  note(dev: string, text: string) {
    const c = this.ctx(dev);
    c.notes.push(text);
  }
  /** The table entry that decided where the frame goes. The first decision in a step wins (the route, not the ACL line after it). */
  decide(dev: string, table: string, entry: string) {
    const c = this.ctx(dev);
    c.decided ??= { table, entry };
  }
  update(dev: string, table: string, entry: string, op: TableUpdate['op'] = 'add') {
    this.ctx(dev).updates.push({ device: dev, table, entry, op });
  }
  /** The handling ends here: the packet reached its target, was dropped, or was not for this device. */
  drops = 0;
  finish(dev: string, how: NonNullable<WalkHop['end']>, text?: string) {
    const c = this.ctx(dev);
    if (how === 'dropped') this.drops++;
    if (text) c.notes.push(text);
    c.end = how;
  }

  /** The device puts a frame on a link. Returns the step's index, so the arrival can point back to it. */
  send(dev: string, iface: string, frame: TraceFrame, peer?: [string, string]): number {
    const c = this.ctx(dev);
    const first = !c.sent.length;
    const hop: Raw = {
      at: dev,
      ingress: c.ingress,
      egress: iface,
      link: peer ? this.linkOf(dev, iface, peer[0], peer[1]) : undefined,
      action: c.notes.length ? c.notes.join(' ') : first ? `${dev} sends the frame out ${iface}.` : `${dev} sends another copy out ${iface}.`,
      decidedBy: c.decided,
      tableUpdates: c.updates.length ? c.updates : undefined,
      headers: {},
      frame,
      from: c.from,
      group: c.group,
    };
    if (!peer) hop.note = `The link on ${iface} is down, so the frame goes nowhere.`;
    c.notes = [];
    c.decided = undefined;
    c.updates = [];
    this.raw.push(hop);
    c.sent.push(this.raw.length - 1);
    return this.raw.length - 1;
  }

  /** Close the current device's handling: if it sent nothing, it gets a final step of its own. */
  end() {
    const c = this.cur;
    this.cur = undefined;
    if (!c) return;
    if (c.sent.length && !c.notes.length && !c.updates.length) return;
    if (c.sent.length && c.notes.length) {
      // More happened after the last frame left (e.g. it also learned something): add it to that step.
      const last = this.raw[c.sent[c.sent.length - 1]];
      last.note = [last.note, ...c.notes].filter(Boolean).join(' ');
      if (c.updates.length) last.tableUpdates = [...(last.tableUpdates ?? []), ...c.updates];
      return;
    }
    if (!c.notes.length && !c.end) return;
    const src = c.from !== undefined ? this.raw[c.from] : undefined;
    this.raw.push({
      at: c.dev,
      ingress: c.ingress,
      action: c.notes.join(' ') || `${c.dev} does nothing more with it.`,
      decidedBy: c.decided,
      tableUpdates: c.updates.length ? c.updates : undefined,
      headers: {},
      frame: src?.frame,
      from: c.from,
      group: c.group,
      end: c.end ?? 'dropped',
    });
    if (c.end === 'ignored' && src) src.ignoredCopy = true;
  }

  /** The finished walk: flooded copies that a device only ignored are folded into a note on the step
   *  that sent them, unless no copy of that flood went anywhere useful. */
  hops(): WalkHop[] {
    this.end();
    const raw = this.raw;
    const drop = new Set<number>();
    const byGroup = new Map<number, number[]>();
    raw.forEach((h, k) => h.egress && byGroup.set(h.group, [...(byGroup.get(h.group) ?? []), k]));
    for (const [, sends] of byGroup) {
      const ignored = sends.filter((k) => raw[k].ignoredCopy);
      if (!ignored.length || ignored.length === sends.length) continue;
      const keep = sends.find((k) => !raw[k].ignoredCopy)!;
      const who: string[] = [];
      for (const k of ignored) {
        drop.add(k);
        raw.forEach((h, j) => h.from === k && !h.egress && (drop.add(j), who.push(`${h.at} (out ${raw[k].egress})`)));
      }
      if (who.length) raw[keep].note = [raw[keep].note, `Copies also went to ${who.join(', ')}, which ignored them: not addressed to them.`].filter(Boolean).join(' ');
      // Carry the first copy's explanation to the kept one if the kept one only says "another copy".
      const first = sends[0];
      if (first !== keep && drop.has(first)) {
        raw[keep].action = raw[first].action;
        raw[keep].decidedBy ??= raw[first].decidedBy;
        raw[keep].tableUpdates = [...(raw[first].tableUpdates ?? []), ...(raw[keep].tableUpdates ?? [])];
        if (!raw[keep].tableUpdates.length) raw[keep].tableUpdates = undefined;
      }
    }
    const out = raw.filter((_, k) => !drop.has(k));
    if (out.length > MAX_STEPS) {
      out.length = MAX_STEPS;
      out[MAX_STEPS - 1].note = `${out[MAX_STEPS - 1].note ?? ''} The walk stops here: more than ${MAX_STEPS} steps usually means a loop or a storm.`.trim();
    }
    return out
      .map(({ frame, from: _f, group: _g, ignoredCopy: _i, ...h }) => ({ ...h, headers: frame ? headersOf(frame) : {} }));
  }
}

const icmpName: Record<string, string> = { echo: 'ICMP echo request', 'echo-reply': 'ICMP echo reply', unreach: 'ICMP destination unreachable', 'ttl-exceeded': 'ICMP time exceeded' };

export function payloadOf(f: TraceFrame): string | undefined {
  if (f.arp) return f.arp.op === 'req' ? `ARP request: who has ${f.arp.tip}? Tell ${f.arp.sip}` : `ARP reply: ${f.arp.sip} is at ${f.arp.smac}`;
  const p = f.ip;
  if (!p) return f.ospf ? 'OSPF hello' : undefined;
  if (p.gre?.inner) return `GRE carrying ${p.gre.inner.src} → ${p.gre.inner.dst} (${p.gre.inner.icmp ? icmpName[p.gre.inner.icmp.type] ?? 'ICMP' : p.gre.inner.proto.toUpperCase()})`;
  if (p.icmp) return `${icmpName[p.icmp.type] ?? 'ICMP'}${p.icmp.type === 'unreach' ? ` (code ${p.icmp.code ?? 0})` : ''}`;
  if (p.dns) return p.dns.a === undefined ? `DNS query: ${p.dns.q}` : p.dns.a ? `DNS answer: ${p.dns.q} = ${p.dns.a}` : `DNS answer: no such name ${p.dns.q}`;
  if (p.dhcp) return `DHCP ${p.dhcp.op.toUpperCase()}`;
  if (p.l4?.flags) return { S: 'TCP SYN (open a connection)', SA: 'TCP SYN-ACK (port open)', R: 'TCP RST (port closed or refused)' }[p.l4.flags] ?? 'TCP';
  return undefined;
}

export function headersOf(f: TraceFrame): HeaderFields {
  const h: HeaderFields = {
    l2: { srcMac: f.src, dstMac: f.dst, vlan: f.vlan !== undefined ? String(f.vlan) : undefined, etherType: f.arp ? '0x0806 (ARP)' : f.ip6 ? '0x86DD (IPv6)' : '0x0800 (IPv4)' },
  };
  if (f.ip) {
    h.l3 = { srcIp: f.ip.src, dstIp: f.ip.dst, ttl: f.ip.ttl, proto: f.ip.proto === 'gre' ? 'GRE (47)' : f.ip.proto.toUpperCase() };
    if (f.ip.l4) h.l4 = { srcPort: f.ip.l4.sport, dstPort: f.ip.l4.dport, flags: f.ip.l4.flags };
  }
  const pl = payloadOf(f);
  if (pl) h.payload = pl;
  return h;
}
