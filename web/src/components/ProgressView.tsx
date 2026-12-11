import type { Concept } from '../types';
import { Mermaid } from './Mermaid';

const label = { solid: 'Solid', shaky: 'Shaky', unknown: 'Not yet' } as const;

const isDue = (c: Concept, now: number) => !!c.dueAt && Date.parse(c.dueAt) <= now;
const acc = (c: Concept) =>
  c.recent.length ? Math.round((100 * c.recent.reduce((s, o) => s + (o === 'correct' ? 1 : o === 'partial' ? 0.5 : 0), 0)) / c.recent.length) : undefined;

function nextReview(c: Concept, now: number) {
  if (!c.dueAt) return '';
  const days = Math.round((Date.parse(c.dueAt) - now) / 86_400_000);
  if (days <= 0) return 'due now';
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

export function ProgressView({ concepts, onPick }: { concepts: Concept[]; onPick: (text: string) => void }) {
  if (!concepts.length)
    return (
      <div className="empty">
        <p>No concepts recorded yet.</p>
        <p className="muted">As you answer, the tutor records what you understand. It carries over to every session.</p>
      </div>
    );
  const ids = new Set(concepts.map((c) => c.id));
  const safe = (s: string) => s.replace(/[^a-zA-Z0-9_]/g, '_');
  const graph = [
    'flowchart LR',
    'classDef solid fill:#064e3b,stroke:#34d399,color:#ecfdf5',
    'classDef shaky fill:#78350f,stroke:#fbbf24,color:#fffbeb',
    'classDef unknown fill:#1e293b,stroke:#64748b,color:#e2e8f0',
    ...concepts.map((c) => `  ${safe(c.id)}["${c.name.replace(/"/g, "'")}"]:::${c.status}`),
    ...concepts.flatMap((c) => c.prereqs.filter((p) => ids.has(p)).map((p) => `  ${safe(p)} --> ${safe(c.id)}`)),
  ].join('\n');
  const counts = { solid: 0, shaky: 0, unknown: 0 };
  concepts.forEach((c) => counts[c.status]++);
  const now = Date.now();
  const due = concepts.filter((c) => isDue(c, now));
  return (
    <div className="progress">
      <div className="progress-counts">
        {(['solid', 'shaky', 'unknown'] as const).map((s) => (
          <span key={s} className={`badge ${s}`}>{label[s]}: {counts[s]}</span>
        ))}
        <span className="spacer" />
        {due.length > 0 ? (
          <button className="btn small primary" onClick={() => onPick(`Let's do my spaced review first (${due.length} due).`)}>
            Start review ({due.length} due)
          </button>
        ) : (
          <span className="muted small">Nothing due for review</span>
        )}
      </div>
      <div className="diagram-stage"><Mermaid source={graph} /></div>
      <table className="kv concepts">
        <tbody>
          {concepts.map((c) => (
            <tr key={c.id}>
              <td><span className={`badge ${c.status}`}>{label[c.status]}</span></td>
              <td>{c.name}</td>
              <td className="small nowrap">
                {acc(c) !== undefined && <span title={`${c.recent.length} recent answers`}>{acc(c)}% </span>}
                <span className={isDue(c, now) ? 'due' : 'muted'}>{nextReview(c, now)}</span>
              </td>
              <td className="muted small">{c.evidence}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
