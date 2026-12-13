import type { HeaderFields, PacketTrace, TableUpdate } from './types';

export const FIELDS: { path: string; label: string; layer: 'L2' | 'L3' | 'L4' | 'Data' }[] = [
  { path: 'l2.srcMac', label: 'Src MAC', layer: 'L2' },
  { path: 'l2.dstMac', label: 'Dst MAC', layer: 'L2' },
  { path: 'l2.vlan', label: '802.1Q VLAN', layer: 'L2' },
  { path: 'l2.etherType', label: 'EtherType', layer: 'L2' },
  { path: 'l3.srcIp', label: 'Src IP', layer: 'L3' },
  { path: 'l3.dstIp', label: 'Dst IP', layer: 'L3' },
  { path: 'l3.ttl', label: 'TTL', layer: 'L3' },
  { path: 'l3.proto', label: 'Protocol', layer: 'L3' },
  { path: 'l3.dscp', label: 'DSCP', layer: 'L3' },
  { path: 'l4.srcPort', label: 'Src port', layer: 'L4' },
  { path: 'l4.dstPort', label: 'Dst port', layer: 'L4' },
  { path: 'l4.flags', label: 'Flags', layer: 'L4' },
  { path: 'payload', label: 'Payload', layer: 'Data' },
];

export function getField(h: HeaderFields | undefined, path: string): string | undefined {
  if (!h) return undefined;
  const v = path.split('.').reduce<any>((o, k) => (o == null ? undefined : o[k]), h);
  return v == null || v === '' ? undefined : String(v);
}

export interface TableView {
  table: string;
  rows: { entry: string; fresh: boolean; hit: boolean }[];
}

/** A device's tables as of hop `upTo` (inclusive): initial state plus every update so far. */
export function tablesAt(trace: PacketTrace | undefined, device: string, upTo: number): TableView[] {
  if (!trace) return [];
  const tables = new Map<string, TableView>();
  const get = (t: string) => {
    if (!tables.has(t)) tables.set(t, { table: t, rows: [] });
    return tables.get(t)!;
  };
  for (const t of trace.initialTables ?? []) if (t.device === device) get(t.table).rows.push(...t.rows.map((entry) => ({ entry, fresh: false, hit: false })));
  trace.hops.slice(0, upTo + 1).forEach((h, i) => {
    for (const u of h.tableUpdates ?? []) {
      if (u.device !== device) continue;
      const t = get(u.table);
      const cur = i === upTo;
      if (u.op === 'add') {
        const r = t.rows.find((x) => x.entry === u.entry);
        if (r) r.fresh = cur;
        else t.rows.push({ entry: u.entry, fresh: cur, hit: false });
      }
      else if (u.op === 'remove') t.rows = t.rows.filter((r) => r.entry !== u.entry);
      else {
        const r = t.rows.find((x) => x.entry === u.entry);
        if (r) r.hit = cur;
        else t.rows.push({ entry: u.entry, fresh: false, hit: cur });
      }
    }
  });
  return [...tables.values()];
}

export const updatesAt = (trace: PacketTrace | undefined, hop: number): TableUpdate[] => trace?.hops[hop]?.tableUpdates ?? [];
