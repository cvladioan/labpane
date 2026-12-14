import type { Concept } from '../types';
import { Mermaid } from './Mermaid';
import { Readiness } from './Readiness';
import { ModuleProgress } from './ModuleProgress';
import type { PaneState } from '../types';
import { useTutor } from '../me';

const label = { solid: 'Solid', shaky: 'Shaky', unknown: 'Not yet' } as const;
const kindLabel = { fact: 'fact', procedure: 'procedure', model: 'model' } as const;

function when(due?: string) {
  if (!due) return 'not scheduled';
  const d = new Date(due);
  const ms = d.getTime() - Date.now();
  if (ms <= 0) return 'due now';
  const days = Math.round(ms / 86400000);
  if (days === 0) return 'later today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

type Props = {
  concepts: Concept[];
  due: number;
  onReview: () => void;
  busy: boolean;
  sessionId?: string;
  module?: string;
  refreshKey?: unknown;
  onTab?: (t: PaneState['activeTab']) => void;
};

/** In a module: this module's progress first, the whole-exam view folded below. */
export function ProgressView(props: Props) {
  const { sessionId, module, refreshKey, onTab } = props;
  if (!module || !sessionId || !onTab) return <OverallProgress {...props} />;
  return (
    <div className="progress-page">
      <ModuleProgress sessionId={sessionId} module={module} refreshKey={refreshKey} onTab={onTab} />
      <details className="mp-overall">
        <summary>Whole exam: readiness by area and the tutor's concept map</summary>
        <OverallProgress {...props} />
      </details>
    </div>
  );
}

function OverallProgress({ concepts, due, onReview, busy }: Props) {
  const tutor = useTutor();
  if (!concepts.length)
    return (
      <div className="progress-page">
        <Readiness refreshKey={due} />
        <div className="empty small-empty">
          <p className="muted">The tutor's concept map fills in as you work with it: what you understand, what is shaky, and when to review.</p>
        </div>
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
  const attempts = concepts.reduce((a, c) => a + c.attempts, 0);
  const correct = concepts.reduce((a, c) => a + c.correct, 0);
  const acc = attempts ? Math.round((correct / attempts) * 100) : null;
  return (
    <div className="progress">
      <Readiness refreshKey={due} />
      <div className="progress-top">
        <div className="progress-counts">
          {(['solid', 'shaky', 'unknown'] as const).map((s) => (
            <span key={s} className={`badge ${s}`}>{label[s]}: {counts[s]}</span>
          ))}
          {acc !== null && (
            <span className={`badge ${acc >= 70 && acc <= 85 ? 'solid' : 'shaky'}`} title="The tutor aims for 70-85%">
              Accuracy {acc}% (target 70-85%)
            </span>
          )}
        </div>
        {tutor && (
          <button className="btn small primary" disabled={!due || busy} onClick={onReview}>
            {due ? `Start review (${due} due)` : 'Nothing due for review'}
          </button>
        )}
      </div>
      <div className="diagram-stage"><Mermaid source={graph} /></div>
      <table className="kv concepts">
        <thead><tr><th>Status</th><th>Concept</th><th>Right</th><th>Next review</th><th>Evidence</th></tr></thead>
        <tbody>
          {concepts.map((c) => (
            <tr key={c.id}>
              <td><span className={`badge ${c.status}`}>{label[c.status]}</span></td>
              <td>{c.name} <span className="muted small">{kindLabel[c.kind] ?? ''}</span></td>
              <td className="muted small">{c.attempts ? `${c.correct}/${c.attempts}` : ''}</td>
              <td className={`small ${when(c.due) === 'due now' ? 'due' : 'muted'}`}>{when(c.due)}</td>
              <td className="muted small">{c.evidence}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
