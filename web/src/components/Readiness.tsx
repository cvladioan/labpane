import { getTrack } from '../tracks';
import { useEffect, useState } from 'react';

interface Domain {
  id: string;
  name: string;
  weight: number;
  modules: number;
  started: number;
  attempts: number;
  accuracy: number | null;
  exam: number | null;
  status: 'ready' | 'working' | 'not started';
  weakest: { id: string; title: string }[];
}
interface Data {
  domains: Domain[];
  totals: { attempts: number; correct: number; today: number; days: number; streak: number };
  lastExam: { score: number; size: number; at: string } | null;
  target: number;
}
const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`);

/** Exam readiness per exam domain (CCNA v2.0 or CKA v1.37), from practice and the last mock exam. */
export function Readiness(props: { refreshKey?: unknown; onExam?: () => void; quietWhenEmpty?: boolean }) {
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => {
    fetch(`/api/readiness?track=${getTrack()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setD)
      .catch(() => {});
  }, [props.refreshKey]);
  if (!d) return null;
  const t = d.totals;
  // Day one on Home: one short line instead of a wall of 0% tiles.
  if (props.quietWhenEmpty && !t.attempts && !d.lastExam) {
    return (
      <section className="readiness rd-empty">
        <p className="muted">
          Your readiness for each of the 5 exam areas shows up here once you answer your first questions. Start with the Continue card above.
        </p>
      </section>
    );
  }
  return (
    <section className="readiness">
      <div className="rd-stats">
        <div className="rd-stat">
          <b>{t.streak}</b>
          <span>day streak</span>
        </div>
        <div className="rd-stat">
          <b>{t.today}</b>
          <span>answered today</span>
        </div>
        <div className="rd-stat">
          <b>{t.attempts ? pct(t.correct / t.attempts) : '–'}</b>
          <span>overall accuracy</span>
        </div>
        <div className="rd-stat">
          <b>{d.lastExam ? pct(d.lastExam.score) : '–'}</b>
          <span>{d.lastExam ? `last mock exam (${d.lastExam.size} q)` : 'no mock exam yet'}</span>
        </div>
      </div>
      <h3>Exam readiness by area</h3>
      <div className="rd-domains">
        {d.domains.map((x) => (
          <div key={x.id} className={`rd-domain ${x.status.replace(' ', '-')}`}>
            <div className="rd-head">
              <span className="rd-name">
                {x.id}. {x.name}
              </span>
              <span className={`rd-badge ${x.status.replace(' ', '-')}`}>{x.status === 'ready' ? 'Ready' : x.status === 'working' ? 'In progress' : 'Not started'}</span>
            </div>
            <div className="rd-bar" title="Modules started in this area">
              <div style={{ width: `${(x.started / Math.max(1, x.modules)) * 100}%` }} />
            </div>
            <div className="rd-meta muted small">
              {x.weight * 100}% of the exam · {x.started}/{x.modules} modules started · practice {pct(x.accuracy)} · last exam {pct(x.exam)}
            </div>
          </div>
        ))}
      </div>
      <p className="muted small">
        An area turns Ready when you have started most of its modules and both your recent practice and your last mock exam are at {pct(d.target)} or
        better.{' '}
        {props.onExam && (
          <button className="linklike" onClick={props.onExam}>
            Take a mock exam
          </button>
        )}
      </p>
    </section>
  );
}
