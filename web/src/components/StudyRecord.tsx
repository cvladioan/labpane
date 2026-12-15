import { trackInfo } from '../tracks';
import { useEffect, useState } from 'react';
import { api, type ExamSummary, type GoalsData } from '../api';

interface RecordData {
  generatedAt: string;
  chapters: {
    title: string;
    modules: { id: string; title: string; done: number; target: number; recent: number | null; mastered: boolean; level: number; labsDone: number; labsTotal: number; attempts: number; lastActive: string | null }[];
  }[];
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const date = (s: string) => new Date(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** A printable record of the work done: per module, labs, mock exams and milestones. Print or save as PDF. */
export function StudyRecord({ onBack }: { onBack: () => void }) {
  const [r, setR] = useState<RecordData | null>(null);
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [g, setG] = useState<GoalsData | null>(null);
  useEffect(() => {
    fetch('/api/record')
      .then((x) => x.json())
      .then(setR, () => {});
    api.exams().then(setExams, () => {});
    api.goals().then(setG, () => {});
  }, []);
  if (!r) return <p className="muted">Loading…</p>;
  const mods = r.chapters.flatMap((c) => c.modules);
  const tot = {
    items: mods.reduce((a, m) => a + m.done, 0),
    target: mods.reduce((a, m) => a + m.target, 0),
    labs: mods.reduce((a, m) => a + m.labsDone, 0),
    labsTotal: mods.reduce((a, m) => a + m.labsTotal, 0),
    mastered: mods.filter((m) => m.mastered).length,
  };
  const finished = exams.filter((e) => e.finishedAt && e.score !== undefined);
  return (
    <div className="record">
      <div className="record-bar no-print">
        <button className="btn small ghost" onClick={onBack}>
          ← Home
        </button>
        <button className="btn small primary" onClick={() => window.print()}>
          Print or save as PDF
        </button>
      </div>
      <h2>{trackInfo().exam} study record</h2>
      <p className="muted">
        Labpane · as of {date(r.generatedAt)}
        {g && ` · ${g.streak}-day streak (best ${g.best})`}
      </p>
      <div className="record-totals">
        <div>
          <b>
            {tot.mastered}/{mods.length}
          </b>
          <span>modules mastered</span>
        </div>
        <div>
          <b>
            {tot.items}/{tot.target}
          </b>
          <span>practice items done</span>
        </div>
        <div>
          <b>
            {tot.labs}/{tot.labsTotal}
          </b>
          <span>lab tasks passed</span>
        </div>
        <div>
          <b>{finished.length ? pct(Math.max(...finished.map((e) => e.score!))) : '–'}</b>
          <span>best mock exam ({finished.length} taken)</span>
        </div>
      </div>
      {r.chapters.map((c) => (
        <section key={c.title} className="record-ch">
          <h3>{c.title}</h3>
          <table className="kv record-table">
            <thead>
              <tr>
                <th>Module</th>
                <th>Practice</th>
                <th>Recent accuracy</th>
                <th>Level</th>
                <th>Labs</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {c.modules.map((m) => (
                <tr key={m.id}>
                  <td>{m.title}</td>
                  <td>
                    {m.done}/{m.target}
                  </td>
                  <td>{m.recent === null ? '–' : pct(m.recent)}</td>
                  <td>L{m.level}</td>
                  <td>{m.labsTotal ? `${m.labsDone}/${m.labsTotal}` : '–'}</td>
                  <td>{m.mastered ? 'Mastered' : m.attempts ? 'In progress' : 'Not started'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      {finished.length > 0 && (
        <section className="record-ch">
          <h3>Mock exams</h3>
          <table className="kv record-table">
            <tbody>
              {finished.map((e) => (
                <tr key={e.id}>
                  <td>{date(e.finishedAt!)}</td>
                  <td>{e.size} questions</td>
                  <td>{pct(e.score!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {g && g.milestones.some((m) => m.done) && (
        <section className="record-ch">
          <h3>Milestones</h3>
          <p>{g.milestones.filter((m) => m.done).map((m) => m.title).join(' · ')}</p>
        </section>
      )}
    </div>
  );
}
