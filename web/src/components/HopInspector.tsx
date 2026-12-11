import { useEffect, useState } from 'react';
import type { HeaderFields, PacketTrace } from '../types';

const FIELDS: { path: string; label: string; layer: 'L2' | 'L3' | 'L4' | 'Data' }[] = [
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

function get(h: HeaderFields | undefined, path: string): string | undefined {
  if (!h) return undefined;
  const v = path.split('.').reduce<any>((o, k) => (o == null ? undefined : o[k]), h);
  return v == null || v === '' ? undefined : String(v);
}

export function HopInspector({ trace, index, onIndex }: { trace: PacketTrace; index: number; onIndex: (i: number) => void }) {
  const [playing, setPlaying] = useState(false);
  const n = trace.hops.length;
  const i = Math.min(index, n - 1);
  const hop = trace.hops[i];
  const prev = i > 0 ? trace.hops[i - 1] : undefined;

  useEffect(() => {
    if (!playing) return;
    if (i >= n - 1) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => onIndex(i + 1), 1800);
    return () => clearTimeout(t);
  }, [playing, i, n, onIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('textarea,input')) return;
      if (e.key === 'ArrowRight') onIndex(Math.min(n - 1, i + 1));
      if (e.key === 'ArrowLeft') onIndex(Math.max(0, i - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [i, n, onIndex]);

  // Fields that differ from the previous hop, plus any the tutor marked as changed.
  const changed = new Set(hop.changed ?? []);
  if (prev) for (const f of FIELDS) if (get(prev.headers, f.path) !== get(hop.headers, f.path)) changed.add(f.path);
  const rows = FIELDS.filter((f) => get(hop.headers, f.path) !== undefined || (prev && get(prev.headers, f.path) !== undefined));

  // Every table entry learned up to this hop, grouped per device and table; this hop's entries are marked new.
  const tables = new Map<string, { entry: string; fresh: boolean }[]>();
  trace.hops.slice(0, i + 1).forEach((h, k) => {
    for (const l of h.learned ?? []) {
      const key = `${h.at} · ${l.table}`;
      const list = (tables.get(key) ?? []).filter((e) => e.entry !== l.entry);
      tables.set(key, [...list, { entry: l.entry, fresh: k === i }]);
    }
  });

  return (
    <div className="inspector">
      <div className="inspector-bar">
        <div className="inspector-title" title={trace.title}>{trace.title}</div>
        <div className="hop-controls">
          <button className="icon-btn" onClick={() => onIndex(Math.max(0, i - 1))} disabled={i === 0} aria-label="Previous hop">‹</button>
          {trace.hops.map((h, k) => (
            <button key={k} className={`hop-chip ${k === i ? 'on' : ''} ${k < i ? 'past' : ''}`} onClick={() => onIndex(k)} title={h.action}>
              {k + 1}<span>{h.at}</span>
            </button>
          ))}
          <button className="icon-btn" onClick={() => onIndex(Math.min(n - 1, i + 1))} disabled={i === n - 1} aria-label="Next hop">›</button>
          <button className="btn small" onClick={() => (i === n - 1 ? (onIndex(0), setPlaying(true)) : setPlaying(!playing))}>
            {playing ? 'Pause' : i === n - 1 ? 'Replay' : 'Play'}
          </button>
        </div>
      </div>
      <div className="inspector-body">
        <div className="hop-what">
          <div className="hop-where">
            <span className="hop-device">{hop.at}</span>
            {hop.ingress && <span className="pill">in {hop.ingress}</span>}
            {hop.egress && <span className="pill">out {hop.egress}</span>}
          </div>
          <p>{hop.action}</p>
          {hop.decidedBy && (
            <div className="decided">
              <span className="decided-table">{hop.decidedBy.table}</span>
              <code>{hop.decidedBy.entry}</code>
            </div>
          )}
          {hop.note && <p className="muted small">{hop.note}</p>}
          {tables.size > 0 && (
            <div className="tables">
              {[...tables].map(([key, entries]) => (
                <div key={key} className="table-block">
                  <div className="table-name">{key}</div>
                  {entries.map((e) => (
                    <div key={e.entry} className={`table-entry mono ${e.fresh ? 'fresh' : ''}`}>
                      {e.fresh && <span className="new-tag">new</span>}
                      {e.entry}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
        <table className="headers">
          <tbody>
            {rows.map((f) => {
              const v = get(hop.headers, f.path);
              const was = prev ? get(prev.headers, f.path) : undefined;
              const ch = changed.has(f.path);
              return (
                <tr key={f.path} className={ch ? 'changed' : ''}>
                  <td className={`layer layer-${f.layer}`}>{f.layer}</td>
                  <td className="fname">{f.label}</td>
                  <td className="fval mono">
                    {v ?? <span className="muted">none</span>}
                    {ch && prev && <span className="was">was {was ?? 'none'}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
