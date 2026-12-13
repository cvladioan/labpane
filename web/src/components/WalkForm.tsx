import { useMemo, useState } from 'react';
import { api, type LabInfo } from '../api';

type Kind = 'ping' | 'tcp' | 'dns';

/** Packet walk: pick who sends what to whom, then follow every step on the lab's map. */
export function WalkForm({ sessionId, lab, start, onDone, onClose }: { sessionId: string; lab: LabInfo; start?: string; onDone: () => void; onClose: () => void }) {
  const names = Object.keys(lab.meta.nodes);
  const senders = names.filter((n) => !/wireless controller|access point/.test(lab.meta.nodes[n].label ?? ''));
  const [from, setFrom] = useState(start && senders.includes(start) ? start : senders.find((n) => lab.meta.nodes[n].kind === 'pc' || lab.meta.nodes[n].kind === 'host') ?? senders[0]);
  const [to, setTo] = useState('');
  const [kind, setKind] = useState<Kind>('ping');
  const [port, setPort] = useState('80');
  const [clear, setClear] = useState(true);
  const [predict, setPredict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Addresses from the lab's map, so the destination is one click away.
  const targets = useMemo(() => {
    const out: { value: string; label: string }[] = [];
    for (const n of lab.meta.topology?.nodes ?? []) {
      for (const f of n.interfaces ?? []) {
        const ip = f.ip?.split('/')[0];
        if (ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip) && n.id !== from) out.push({ value: ip, label: `${n.id} ${f.name}` });
      }
      const name = n.label?.match(/\(([\w.-]+\.[a-z]+)\)/)?.[1];
      if (name) out.push({ value: name, label: n.id });
    }
    return out;
  }, [lab, from]);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.labWalk(sessionId, { from, to: to.trim(), kind, port: kind === 'tcp' ? Number(port) : undefined, clear, predict });
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="walk-form"
      aria-label="Walk a packet"
      onSubmit={(e) => {
        e.preventDefault();
        if (to.trim() && !busy) go();
      }}
    >
      <div className="walk-head">
        <b>Walk a packet</b>
        <span className="muted small">Send one packet and follow every decision each device makes, on the map.</span>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="walk-row">
        <label>
          <span>From</span>
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            {senders.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          <span>What</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="ping">Ping</option>
            <option value="tcp">TCP connection</option>
            <option value="dns">DNS lookup</option>
          </select>
        </label>
        {kind === 'tcp' && (
          <label className="walk-port">
            <span>Port</span>
            <input value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))} inputMode="numeric" aria-label="TCP port" />
          </label>
        )}
        <label className="walk-to">
          <span>{kind === 'dns' ? 'Name to look up' : 'To'}</span>
          <input value={to} onChange={(e) => setTo(e.target.value)} placeholder={kind === 'dns' ? 'www.lab.local' : 'IP address or name'} list="walk-targets" autoFocus />
          <datalist id="walk-targets">
            {targets.filter((t) => (kind === 'dns' ? !/^\d/.test(t.value) : true)).map((t) => (
              <option key={t.value + t.label} value={t.value}>
                {t.label}
              </option>
            ))}
          </datalist>
        </label>
        <button className="btn primary small" disabled={busy || !to.trim()}>
          {busy ? 'Walking…' : 'Walk it'}
        </button>
      </div>
      <div className="walk-row walk-opts">
        <label className="check">
          <input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} /> Start with empty ARP caches and MAC tables (see the whole story)
        </label>
        <label className="check">
          <input type="checkbox" checked={predict} onChange={(e) => setPredict(e.target.checked)} /> Let me predict the headers at some steps first
        </label>
      </div>
      {err && <div className="lab-error">{err}</div>}
    </form>
  );
}
