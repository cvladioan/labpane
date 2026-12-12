import { mdInline } from '../md';
import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { dailyApi, type DailyAnswer, type DailySession } from '../api';
import { DrillRunner } from './BuildItView';
import './DailyView.css';

const md = (s: string) => <ReactMarkdown remarkPlugins={[remarkGfm]}>{s}</ReactMarkdown>;
const TYPE_LABEL: Record<string, string> = { mcq: 'Question', short: 'Short answer', free: 'Explain it' };

type Done = { module: string; moduleTitle: string; correct: boolean };

/** Today's practice: due reviews, a few fresh items and a drill, mixed across started modules. */
export function DailyView(props: { cardsDue: number; onCards: () => void; onOpenModule: (id: string) => void; onChanged: () => void }) {
  const { cardsDue, onCards, onOpenModule, onChanged } = props;
  const [session, setSession] = useState<DailySession | null>(null);
  const [idx, setIdx] = useState(0);
  const [done, setDone] = useState<Done[]>([]);
  const [text, setText] = useState('');
  const [result, setResult] = useState<(DailyAnswer & { answer?: string | number }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    dailyApi.get().then(setSession).catch((e) => setErr(e.message));
  }, []);

  const entry = session?.entries[idx];
  const item = entry?.kind === 'item' ? entry.item : undefined;
  const graded = !!result && 'correct' in result;

  useEffect(() => {
    setText('');
    setResult(null);
    setErr(undefined);
    setTimeout(() => input.current?.focus(), 0);
  }, [idx, session]);
  useEffect(() => {
    if (graded) nextBtn.current?.focus();
  }, [graded]);

  const finish = (correct: boolean) => {
    if (!entry) return;
    setDone((d) => [...d, { module: entry.module, moduleTitle: entry.moduleTitle, correct }]);
    onChanged();
  };
  const next = () => setIdx((i) => i + 1);
  const answer = async (a: string | number) => {
    if (!entry || !item || busy || result) return;
    setBusy(true);
    setErr(undefined);
    try {
      const r = await dailyApi.answer(entry.module, item.id, a);
      setResult({ ...r, answer: a });
      if ('correct' in r) finish(r.correct);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const selfGrade = async (correct: boolean) => {
    if (!entry || !item) return;
    setBusy(true);
    try {
      await dailyApi.grade(entry.module, item.id, correct);
      finish(correct);
      next();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  // Keys: 1-9 pick an option, Enter moves on once answered.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (item?.type === 'mcq' && !result && /^[1-9]$/.test(e.key) && Number(e.key) <= (item.options?.length ?? 0)) answer(Number(e.key) - 1);
      else if (graded && e.key === 'Enter' && tag !== 'BUTTON') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (err && !session) return <div className="cards"><div className="error">{err}</div></div>;
  if (!session) return <div className="empty">Loading today's practice…</div>;

  const left = session.entries.slice(idx);
  const already = session.total - session.entries.length; // answered earlier today
  const minutes = Math.max(1, Math.round(left.reduce((a, e) => a + (e.kind === 'drill' ? 3 : 0.75), 0)));
  const pct = session.total ? Math.round(((already + idx) / session.total) * 100) : 0;
  const right = done.filter((d) => d.correct).length;
  const perModule = [...done.reduce((m, d) => {
    const x = m.get(d.module) ?? { title: d.moduleTitle, right: 0, total: 0 };
    x.total++;
    if (d.correct) x.right++;
    return m.set(d.module, x);
  }, new Map<string, { title: string; right: number; total: number }>())];

  return (
    <div className="cards daily">
      <div className="cards-head">
        <div>
          <span className="reading-kicker">Today's practice</span>
          <h2>{entry ? `${left.length} to go · ~${minutes} min` : 'All done for today'}</h2>
        </div>
        {entry && (
          <div className="cards-counts">
            {session.counts.due > 0 && <span className="pill due">{session.counts.due} review</span>}
            {session.counts.fresh > 0 && <span className="pill new">{session.counts.fresh} new</span>}
            {session.counts.drills > 0 && <span className="pill">{session.counts.drills} build it</span>}
          </div>
        )}
      </div>
      {session.total > 0 && (
        <div className="daily-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${pct}%` }} />
        </div>
      )}

      {session.nothingStudied && (
        <div className="cards-done">
          <h3>Nothing to review yet</h3>
          <p className="muted">Start a module first: read it and do some practice, then it shows up here.</p>
        </div>
      )}

      {entry?.kind === 'drill' && (
        <div className="daily-drill">
          <ModuleChip title={entry.moduleTitle} onClick={() => onOpenModule(entry.module)} />
          <DrillRunner key={entry.drillId} drillId={entry.drillId} onDone={(r) => (finish(r.correct), next())} />
        </div>
      )}

      {entry?.kind === 'item' && item && (
        <div className={`practice-card ${graded ? ((result as { correct: boolean }).correct ? 'right' : 'wrong') : ''}`}>
          <div className="pc-head">
            <span className={`type-tag t-${item.type}`}>{TYPE_LABEL[item.type] ?? item.type}</span>
            {item.level && <span className="level-tag">Level {item.level}</span>}
            <ModuleChip title={entry.moduleTitle} onClick={() => onOpenModule(entry.module)} />
          </div>
          <div className="pc-prompt">{md(item.prompt)}</div>

          {item.type === 'mcq' && (
            <div className="pc-options">
              {item.options!.map((o, i) => {
                const r = graded ? (result as { expected: string }) : null;
                const isRight = r && r.expected === o;
                const chosen = result?.answer === i;
                return (
                  <button key={i} className={`pc-option ${isRight ? 'right' : ''} ${chosen && !isRight ? 'wrong' : ''}`} disabled={!!result || busy} onClick={() => answer(i)}>
                    <span className="opt-key">{i + 1}</span>
                    <span>{mdInline(o)}</span>
                  </button>
                );
              })}
            </div>
          )}

          {item.type === 'short' && (
            <form className="pc-short" onSubmit={(e) => (e.preventDefault(), text.trim() && answer(text.trim()))}>
              <input ref={input} className="mono" value={text} onChange={(e) => setText(e.target.value)} disabled={!!result || busy} placeholder={item.kind === 'list' ? 'Comma separated' : 'Your answer'} autoComplete="off" spellCheck={false} />
              {!result && <button className="btn" disabled={!text.trim() || busy}>Check</button>}
            </form>
          )}

          {item.type === 'free' && (
            <div className="pc-free">
              <textarea ref={input} rows={4} value={text} onChange={(e) => setText(e.target.value)} disabled={!!result || busy} placeholder="Explain in your own words, then compare with the model answer." />
              {!result && (
                <button className="btn" disabled={!text.trim() || busy} onClick={() => answer(text.trim())}>
                  Show model answer
                </button>
              )}
              {result && 'rubric' in result && (
                <>
                  <div className="daily-rubric">
                    <div className="muted small">A good answer covers</div>
                    {md(result.rubric)}
                  </div>
                  <div className="pc-buttons">
                    <button className="btn" disabled={busy} onClick={() => selfGrade(true)}>I got it right</button>
                    <button className="btn ghost" disabled={busy} onClick={() => selfGrade(false)}>I missed it</button>
                  </div>
                </>
              )}
            </div>
          )}

          {err && <div className="pc-error">{err}</div>}

          {graded && (() => {
            const r = result as { correct: boolean; expected: string; explain?: string };
            return (
              <div className="pc-result">
                <div className="verdict">
                  {r.correct ? 'Right.' : 'Not quite.'}
                  {!r.correct && item.type !== 'mcq' && <> Expected <code>{r.expected}</code>.</>}
                </div>
                {r.explain && <div className="explain">{md(r.explain)}</div>}
                <div className="pc-buttons">
                  <button ref={nextBtn} className="btn" onClick={next}>Next →</button>
                </div>
              </div>
            );
          })()}
          {!result && (
            <div className="pc-skip">
              <button className="link-btn muted" onClick={next} disabled={busy}>Skip</button>
            </div>
          )}
        </div>
      )}

      {!entry && !session.nothingStudied && (
        <div className="cards-done">
          <div className="cards-done-big">✓</div>
          <h3>{done.length ? `${right}/${done.length} right` : session.total ? "You've done today's practice" : 'Nothing due today'}</h3>
          {perModule.length > 0 && (
            <ul className="daily-summary">
              {perModule.map(([id, x]) => (
                <li key={id}>
                  <button className="link-btn" onClick={() => onOpenModule(id)}>{x.title}</button>
                  <span className={x.right === x.total ? 'ok' : 'muted'}>{x.right}/{x.total}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="muted">Come back tomorrow: what you missed and what is due comes back, spaced out over the days.</p>
          {cardsDue > 0 && (
            <button className="btn ghost" onClick={onCards}>
              {cardsDue} flashcard{cardsDue === 1 ? '' : 's'} due →
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ModuleChip({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button className="daily-chip" onClick={onClick} title="Open this module">
      {title}
    </button>
  );
}
