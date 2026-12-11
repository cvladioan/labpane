import type { Concept } from '../types';
import { Mermaid } from './Mermaid';

const label = { solid: 'Solid', shaky: 'Shaky', unknown: 'Not yet' } as const;

export function ProgressView({ concepts }: { concepts: Concept[] }) {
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
  return (
    <div className="progress">
      <div className="progress-counts">
        {(['solid', 'shaky', 'unknown'] as const).map((s) => (
          <span key={s} className={`badge ${s}`}>{label[s]}: {counts[s]}</span>
        ))}
      </div>
      <div className="diagram-stage"><Mermaid source={graph} /></div>
      <table className="kv concepts">
        <tbody>
          {concepts.map((c) => (
            <tr key={c.id}>
              <td><span className={`badge ${c.status}`}>{label[c.status]}</span></td>
              <td>{c.name}</td>
              <td className="muted small">{c.evidence}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
