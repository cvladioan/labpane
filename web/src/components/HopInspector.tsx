import { useEffect, useState } from 'react';
import type { PacketTrace, PredictionResult } from '../types';
import { FIELDS, getField, updatesAt } from '../trace';

interface Props {
  trace: PacketTrace;
  index: number;
  onIndex: (i: number) => void;
  predictions: PredictionResult[];
  onPredict: (hop: number, guesses: Record<string, string>, reasoning: string) => Promise<void>;
  busy: boolean;
}

export function HopInspector({ trace, index, onIndex, predictions, onPredict, busy: tutorBusy }: Props) {
  const [playing, setPlaying] = useState(false);
  const walk = trace.source === 'sim'; // a packet walk from the simulator: checked locally, the tutor is not involved
  const busy = walk ? false : tutorBusy;
  const n = trace.hops.length;
  const i = Math.min(index, n - 1);
  const hop = trace.hops[i];
  const prev = i > 0 ? trace.hops[i - 1] : undefined;
  const result = predictions.find((p) => p.hop === i);
  const mustPredict = !!hop.predict?.length && !result;
  // The learner cannot skip past a hop they still have to predict.
  const firstLocked = trace.hops.findIndex((h, k) => h.predict?.length && !predictions.some((p) => p.hop === k));
  const maxReach = firstLocked === -1 ? n - 1 : firstLocked;

  useEffect(() => {
    if (!playing) return;
    if (i >= maxReach) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => onIndex(i + 1), 1800);
    return () => clearTimeout(t);
  }, [playing, i, maxReach, onIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('textarea,input')) return;
      if (e.key === 'ArrowRight') onIndex(Math.min(maxReach, i + 1));
      if (e.key === 'ArrowLeft') onIndex(Math.max(0, i - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [i, maxReach, onIndex]);

  // Fields that differ from the previous hop, plus any the tutor marked as changed.
  const changed = new Set(hop.changed ?? []);
  if (prev) for (const f of FIELDS) if (getField(prev.headers, f.path) !== getField(hop.headers, f.path)) changed.add(f.path);
  const predictSet = new Set(hop.predict ?? []);
  const rows = FIELDS.filter((f) => predictSet.has(f.path) || getField(hop.headers, f.path) !== undefined || (prev && getField(prev.headers, f.path) !== undefined));
  const updates = updatesAt(trace, i);

  return (
    <div className="inspector">
      <div className="inspector-bar">
        <div className="inspector-title" title={trace.title}>{trace.title}</div>
        <div className="hop-controls">
          <button className="icon-btn" onClick={() => onIndex(Math.max(0, i - 1))} disabled={i === 0} aria-label="Previous hop">‹</button>
          {trace.hops.map((h, k) => {
            const pr = predictions.find((p) => p.hop === k);
            const score = pr ? `${pr.fields.filter((f) => f.ok).length}/${pr.fields.length}` : '';
            return (
              <button
                key={k}
                className={`hop-chip ${k === i ? 'on' : ''} ${k < i ? 'past' : ''} ${h.predict?.length && !pr ? 'todo' : ''}`}
                onClick={() => onIndex(k)}
                disabled={k > maxReach}
                title={h.predict?.length && !pr ? 'You predict this hop' : h.action}
              >
                {k + 1}<span>{h.at}</span>
                {h.predict?.length ? <em className={pr ? (pr.fields.every((f) => f.ok) ? 'good' : 'bad') : ''}>{pr ? score : '?'}</em> : null}
              </button>
            );
          })}
          <button className="icon-btn" onClick={() => onIndex(Math.min(maxReach, i + 1))} disabled={i >= maxReach} aria-label="Next hop">›</button>
          <button className="btn small" disabled={mustPredict} onClick={() => (i >= maxReach ? (onIndex(0), setPlaying(true)) : setPlaying(!playing))}>
            {playing ? 'Pause' : i >= maxReach ? 'Replay' : 'Play'}
          </button>
        </div>
      </div>
      {walk && trace.summary && (
        <div className={`walk-summary ${trace.ok ? 'ok' : 'bad'}`} role="status">
          <b>{trace.ok ? '✓ Got through.' : '✗ Did not get through.'}</b> {trace.summary.replace(/^It worked\.\s*/, '')}
        </div>
      )}
      {mustPredict ? (
        <PredictForm key={`${trace.id}:${i}`} hopIndex={i} at={hop.at} ingress={hop.ingress} egress={hop.egress} fields={hop.predict!} onPredict={onPredict} busy={busy} walk={walk} />
      ) : (
        <div className="inspector-body">
          <div className="hop-what">
            <div className="hop-where">
              <span className="hop-device">{hop.at}</span>
              {hop.ingress && <span className="pill">in {hop.ingress}</span>}
              {hop.egress && <span className="pill">out {hop.egress}</span>}
              {hop.end && <span className={`pill walk-end ${hop.end}`}>{hop.end === 'delivered' ? 'arrives' : hop.end === 'ignored' ? 'ignored' : 'stops here'}</span>}
            </div>
            {walk ? (
              <ol className="walk-steps">
                {hop.action.split(/(?<=[.)])\s+(?=[A-Z(])/).map((x, k) => (
                  <li key={k}>{x}</li>
                ))}
              </ol>
            ) : (
              <p>{hop.action}</p>
            )}
            {hop.decidedBy && (
              <div className="decided">
                <span className="decided-table">{hop.decidedBy.table}</span>
                <code>{hop.decidedBy.entry}</code>
              </div>
            )}
            {updates.length > 0 && (
              <div className="learned">
                {updates.map((u, k) => (
                  <div key={k} className={`learned-row op-${u.op}`}>
                    <span className="learned-op">{u.op === 'add' ? '+' : u.op === 'remove' ? '−' : '→'}</span>
                    <span className="learned-dev">{u.device}</span>
                    <span className="muted small">{u.table}</span>
                    <code>{u.entry}</code>
                  </div>
                ))}
              </div>
            )}
            {hop.note && <p className="muted small">{hop.note}</p>}
          </div>
          <table className="headers">
            <tbody>
              {rows.map((f) => {
                const v = getField(hop.headers, f.path);
                const was = prev ? getField(prev.headers, f.path) : undefined;
                const ch = changed.has(f.path);
                const pr = result?.fields.find((x) => x.path === f.path);
                return (
                  <tr key={f.path} className={`${ch ? 'changed' : ''} ${pr ? (pr.ok ? 'guess-ok' : 'guess-bad') : ''}`}>
                    <td className={`layer layer-${f.layer}`}>{f.layer}</td>
                    <td className="fname">{f.label}</td>
                    <td className="fval mono">
                      {v ?? <span className="muted">none</span>}
                      {pr && <span className="guess">{pr.ok ? '✓ you said' : '✗ you said'} {pr.guess || 'none'}</span>}
                      {ch && prev && !pr && <span className="was">was {was ?? 'none'}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PredictForm(props: {
  hopIndex: number;
  at: string;
  ingress?: string;
  egress?: string;
  fields: string[];
  onPredict: Props['onPredict'];
  busy: boolean;
  walk?: boolean;
}) {
  const { hopIndex, at, ingress, egress, fields, onPredict, busy, walk } = props;
  const [guesses, setGuesses] = useState<Record<string, string>>({});
  const [reasoning, setReasoning] = useState('');
  const [sending, setSending] = useState(false);
  const labels = Object.fromEntries(FIELDS.map((f) => [f.path, f]));
  const submit = async () => {
    setSending(true);
    try {
      await onPredict(hopIndex, guesses, reasoning);
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="predict">
      <div className="predict-head">
        <span className="question-tag">Your prediction</span>
        <span>
          The frame at <b>{at}</b>
          {egress ? <> leaving <b>{egress}</b></> : ingress ? <> arriving on <b>{ingress}</b></> : null}. Fill in the fields; leave blank or type "none" if absent.
          {walk && ' MAC addresses you need have already shown up in earlier steps, or click a device on the map to see its tables.'}
        </span>
      </div>
      <div className="predict-grid">
        {fields.map((p) => (
          <label key={p} className="predict-field">
            <span className={`layer layer-${labels[p]?.layer ?? 'L2'}`}>{labels[p]?.layer}</span>
            <span className="fname">{labels[p]?.label ?? p}</span>
            <input
              className="mono"
              value={guesses[p] ?? ''}
              onChange={(e) => setGuesses({ ...guesses, [p]: e.target.value })}
              placeholder="?"
              aria-label={`Predict ${labels[p]?.label ?? p}`}
            />
          </label>
        ))}
      </div>
      {!walk && <textarea className="predict-why" value={reasoning} onChange={(e) => setReasoning(e.target.value)} placeholder="Why? Think out loud: which table or rule decides each field." rows={2} />}
      <div className="predict-actions">
        <button className="btn primary small" onClick={submit} disabled={busy || sending}>
          {sending ? 'Checking…' : 'Check my prediction'}
        </button>
        {busy && <span className="muted small">Wait for the tutor to finish.</span>}
      </div>
    </div>
  );
}
