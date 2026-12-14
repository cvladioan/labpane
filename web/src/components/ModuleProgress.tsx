import { useEffect, useState } from 'react';
import { api, type ModuleProgressData, type ProveStatus } from '../api';
import type { PaneState } from '../types';

const pct = (x: number | null | undefined) => (x === null || x === undefined ? '–' : `${Math.round(x * 100)}%`);
const TYPE: Record<string, string> = { mcq: 'Multiple choice', short: 'Typed answers', lab: 'Lab tasks', drill: 'Generated drills', free: 'Explain in words', other: 'Other' };
const dayName = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'narrow' });

/** This module only: the ladder, labs, flashcards, last 14 days and the items to retry. */
export function ModuleProgress(props: { sessionId: string; module: string; refreshKey?: unknown; onTab: (t: PaneState['activeTab']) => void }) {
  const { sessionId, module, refreshKey, onTab } = props;
  const [d, setD] = useState<ModuleProgressData | null>(null);
  const [err, setErr] = useState(false);
  const [pv, setPv] = useState<ProveStatus | null>(null);
  useEffect(() => {
    api.moduleProgress(module).then(setD, () => setErr(true));
    api.proveStatus(module).then(setPv, () => setPv(null));
  }, [module, refreshKey]);
  if (err) return null;
  if (!d) return <p className="muted small">Loading this module's progress…</p>;
  const s = d.stats;
  const done = Math.min(s.done, s.target);
  const retry = (id: string) => api.practicePick(sessionId, id, 'practice').then(() => onTab('practice'));
  const firstWrong = d.weak.find((w) => !w.lastCorrect);
  const go = () => {
    if (d.next.action === 'weak' && firstWrong) return retry(firstWrong.id);
    onTab(d.next.action === 'cards' ? 'practice' : d.next.action === 'weak' ? 'practice' : d.next.action);
  };
  const max = Math.max(1, ...d.days.map((x) => x.attempts));
  const types = Object.entries(d.types).sort((a, b) => b[1].attempts - a[1].attempts);
  return (
    <section className="mp" aria-label={`Progress in ${d.title}`}>
      <div className="mp-head">
        <div>
          <div className="eyebrow">This module</div>
          <h3>{d.title}</h3>
          <div className="muted small">
            {s.mastered
              ? 'Mastered'
              : s.learned && s.check
                ? `Learned. Check from ${s.check.due}: ${s.check.done}/10 mixed answers so far (needs 80%)`
                : `${done}/${s.target} items done`}
            {s.recent !== null && ` · ${pct(s.recent)} on your last ${Math.min(20, s.attempts)} answers (mastery needs 85%)`}
          </div>
        </div>
        <div className="mp-next">
          <span>{d.next.text}</span>
          {d.next.action !== 'cards' && (
            <button className="btn small primary" onClick={go}>
              {d.next.action === 'read' ? 'Read' : d.next.action === 'lab' ? 'Open labs' : d.next.action === 'weak' ? 'Retry' : 'Practise'} →
            </button>
          )}
        </div>
      </div>

      <div className="mp-tiles">
        <div className="rd-stat">
          <b>
            {done}/{s.target}
          </b>
          <span>practice items</span>
        </div>
        <div className="rd-stat">
          <b>{d.labs.total ? `${d.labs.done}/${d.labs.total}` : '–'}</b>
          <span>{d.labs.total ? `lab tasks${d.labs.tried ? ` · ${d.labs.tried} tried` : ''}` : 'no labs here'}</span>
        </div>
        <div className="rd-stat">
          <b>{d.cards.total ? `${d.cards.learned}/${d.cards.total}` : '–'}</b>
          <span>{d.cards.total ? `flashcards seen${d.cards.due ? ` · ${d.cards.due} due` : ''}` : 'no flashcards'}</span>
        </div>
        <div className="rd-stat">
          <b>{d.activeDays}</b>
          <span>active days of the last 14</span>
        </div>
      </div>

      <h4>Path to mastery</h4>
      <ol className="mp-path" aria-label="Steps to master this module">
        {(() => {
          const today = new Date().toISOString().slice(0, 10);
          const c = s.check;
          const early = c ? today < c.due : true;
          const steps = [
            { ok: done >= s.target, title: 'Answer every item right once', note: `${done}/${s.target} items` },
            { ok: s.learned, title: '85% on your last 20 answers', note: s.recent === null ? 'no answers yet' : `${pct(s.recent)} now` },
            {
              ok: !!c?.passed,
              title: '3-day check: 10 mixed answers, 80% right',
              note: !c ? '–' : c.passed ? `passed (${pct(c.recent)})` : early ? `opens ${c.due}${s.attempts ? '' : ' (3 days after your first answer)'}` : `${c.done}/10 answers${c.recent !== null ? ` · ${pct(c.recent)}` : ''}`,
            },
          ];
          const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' }) : '');
          const prove: { ok: boolean; title: string; note: string; go?: () => void }[] = pv?.available
            ? [
                {
                  ok: pv.proven,
                  title: 'Prove it: unseen questions, explain why, incidents',
                  note: pv.retained
                    ? 'proven and retained'
                    : pv.proven
                      ? `proven · re-check ${shortDate(pv.retainDue)}`
                      : pv.passed
                        ? 'test passed, incidents left'
                        : s.mastered
                          ? 'ready to take'
                          : 'after the 3-day check',
                  go: () => onTab('prove'),
                },
              ]
            : [];
          return [...steps, ...prove].map((st: { ok?: boolean; title: string; note: string; go?: () => void }, k) => (
            <li key={k} className={`mp-step ${st.ok ? 'ok' : ''}`}>
              <span className="mp-sn">{st.ok ? '✓' : k + 1}</span>
              <span>
                {st.title}
                <span className="muted small"> · {st.note}</span>
                {st.go && (
                  <button className="link-btn mp-go" onClick={st.go}>
                    Open →
                  </button>
                )}
              </span>
            </li>
          ));
        })()}
      </ol>
      <p className="muted small mp-why">The 3-day check is there because getting it right today is not the same as remembering it next week: answers from 3 or more days after you started this module count. Prove it then checks that you understand it: questions you have never seen, only sure answers count, and you explain why.</p>

      <h4>Level ladder</h4>
      <ol className="mp-ladder">
        {s.levels
          .filter((l) => l.items || l.drills)
          .map((l) => {
            const state = l.passed ? 'passed' : l.skipped ? 'skipped' : l.level === s.level ? 'current' : l.level < s.level ? 'passed' : 'later';
            return (
              <li key={l.level} className={`mp-rung ${state}`}>
                <span className="mp-l">L{l.level}</span>
                <span className="mp-name">
                  {l.name}
                  <span className="muted small"> · {l.about}</span>
                </span>
                <span className="mp-bar" title="Accuracy on your last 10 answers at this level (80% passes)">
                  <span style={{ width: `${Math.round((l.recent ?? 0) * 100)}%` }} />
                  <i style={{ left: '80%' }} />
                </span>
                <span className="mp-acc">{l.attempts ? pct(l.recent) : '–'}</span>
                <span className="mp-state">{state === 'passed' ? '✓ passed' : state === 'skipped' ? 'skipped' : state === 'current' ? 'you are here' : 'later'}</span>
              </li>
            );
          })}
      </ol>

      <div className="mp-cols">
        <div>
          <h4>Last 14 days</h4>
          <div className="mp-days" role="img" aria-label={`${d.days.reduce((a, x) => a + x.attempts, 0)} answers in the last 14 days`}>
            {d.days.map((x) => (
              <div key={x.date} className="mp-day" title={`${x.date}: ${x.correct}/${x.attempts} right`}>
                <span className={`mp-col ${x.attempts ? "" : "none"}`} style={{ height: `${(x.attempts / max) * 100}%` }}>
                  <span className="mp-ok" style={{ height: `${x.attempts ? (x.correct / x.attempts) * 100 : 0}%` }} />
                </span>
                <span className="mp-dn">{dayName(x.date)}</span>
              </div>
            ))}
          </div>
          {types.length > 0 && (
            <table className="kv mp-types">
              <tbody>
                {types.map(([t, a]) => (
                  <tr key={t}>
                    <td>{TYPE[t] ?? t}</td>
                    <td className="muted small">
                      {a.correct}/{a.attempts}
                    </td>
                    <td className={a.correct / a.attempts >= 0.8 ? 'good' : a.correct / a.attempts < 0.6 ? 'bad' : ''}>{pct(a.correct / a.attempts)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div>
          <h4>To retry</h4>
          {d.weak.length ? (
            <ul className="mp-weak">
              {d.weak.map((w) => (
                <li key={w.id}>
                  <span className={`check-mark ${w.lastCorrect ? '' : 'bad'}`}>{w.lastCorrect ? '◐' : '✗'}</span>
                  <span className="mp-wtext">
                    {w.prompt}
                    <span className="muted small">
                      {' '}
                      · L{w.level} · wrong {w.wrong}×{w.right ? `, right ${w.right}×` : ''}
                    </span>
                  </span>
                  <button className="btn small ghost" onClick={() => retry(w.id)}>
                    Retry
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">{s.attempts ? 'Nothing to retry: every item you missed, you later got right.' : 'Items you get wrong show up here so you can retry them.'}</p>
          )}
        </div>
      </div>
    </section>
  );
}
