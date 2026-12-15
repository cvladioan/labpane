import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { mdInline } from '../md';
import { api } from '../api';
import type { PaneState, PracticeItemView, PracticeResult } from '../types';
import { MiniMap } from './TopologyView';
import { StepBar } from './StepBar';
import { useTutor } from '../me';
import { MatchInput, MultiInput, OrderInput, pickCount } from './ItemInputs';

const TYPE_LABEL: Record<PracticeItemView['type'], string> = {
  mcq: 'Question',
  order: 'Put in order',
  short: 'Short answer',
  free: 'Explain it',
  lab: 'Lab task',
  multi: 'Choose more than one',
  match: 'Match the pairs',
};

const md = (s: string) => <ReactMarkdown remarkPlugins={[remarkGfm]}>{s}</ReactMarkdown>;

/** Module header: progress to the target, recent accuracy and mastery. */
export function ModuleProgressBar({ pane, onLevel }: { pane: PaneState; onLevel?: (level: number) => void }) {
  const st = pane.practice?.stats;
  if (!st) return null;
  const pct = Math.min(100, Math.round((st.done / Math.max(1, st.target)) * 100));
  return (
    <div className="practice-progress">
      <div className="pp-row">
        <strong>{pane.practice!.moduleTitle}</strong>
        <span className="muted small">
          {Math.min(st.done, st.target)}/{st.target} done
          {st.recent !== null && ` · ${Math.round(st.recent * 100)}% recent`}
        </span>
        {st.mastered && <span className="badge solid">Mastered</span>}
      </div>
      <div className="pp-bar" role="progressbar" aria-label="Module progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${pct}%` }} />
      </div>
      {st.levels && (
        <ol className="ladder" aria-label="Difficulty ladder">
          {st.levels
            .filter((l) => l.items || l.drills)
            .map((l) => {
              const cur = l.level === st.level;
              const locked = !l.passed && !l.skipped && l.level > (st.level ?? 1);
              const tip = `${l.about}${l.attempts ? ` · ${l.attempts} answered${l.recent !== null ? `, ${Math.round(l.recent * 100)}% of the last 10` : ''}` : ''}${l.passed ? ' · passed' : l.skipped ? ' · skipped' : cur ? ' · reach 80% here to unlock the next level' : ''}`;
              return (
                <li key={l.level} className={`rung ${l.passed ? 'passed' : ''} ${l.skipped ? 'skipped' : ''} ${cur ? 'cur' : ''} ${locked ? 'locked' : ''}`}>
                  <button
                    type="button"
                    disabled={!onLevel || cur}
                    title={onLevel && !cur ? `${tip}\n\nClick to ${locked ? 'skip ahead to' : 'work at'} this level` : tip}
                    onClick={() => {
                      if (!onLevel) return;
                      if (locked && !confirm(`Skip ahead to level ${l.level}, ${l.name}? The easier levels still come back now and then as review. You can come back down any time.`)) return;
                      onLevel(l.level);
                    }}
                  >
                    <span className="rung-n">{l.passed ? '✓' : l.level}</span>
                    {l.name}
                    {locked && onLevel && <span className="rung-skip">skip to</span>}
                  </button>
                </li>
              );
            })}
        </ol>
      )}
    </div>
  );
}

export function PracticeView(props: { sessionId: string; pane: PaneState; busy: boolean; onAsk: (text: string) => void; onTab: (t: PaneState['activeTab']) => void }) {
  const { sessionId, pane, busy, onAsk, onTab } = props;
  const tutor = useTutor();
  const p = pane.practice;
  const item = p?.item;
  const result: PracticeResult | undefined = p?.result && item && p.result.itemId === item.id ? p.result : undefined;
  const [text, setText] = useState('');
  const [picks, setPicks] = useState<number[]>([]); // multi: chosen options; match: option per left (-1 empty)
  const [hints, setHints] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setText('');
    setPicks(item?.type === 'match' ? (item.lefts ?? []).map(() => -1) : item?.type === 'order' ? (item.options ?? []).map((_, i) => i) : []);
    setHints(0);
    setError(undefined);
    setTimeout(() => input.current?.focus(), 0);
  }, [item?.id]);
  useEffect(() => {
    if (result && result.correct !== null) nextBtn.current?.focus();
  }, [result?.correct, result]);

  // "How sure are you?" on hard items: a guess that turns out wrong is less worrying than a sure miss.
  const [unsure, setUnsure] = useState(false);
  useEffect(() => setUnsure(false), [item?.id]);

  const run = async (fn: () => Promise<unknown>) => {
    setPending(true);
    setError(undefined);
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setPending(false);
    }
  };
  const next = () => run(() => api.practiceNext(sessionId));
  const skip = () => run(() => api.practiceNext(sessionId, true));
  const answer = (a: string | number) => item && run(() => api.practiceAnswer(sessionId, item.id, a, item.askSure ? !unsure : undefined));
  const selfGrade = (correct: boolean) => item && run(() => api.practiceSelfGrade(sessionId, item.id, correct));
  const checkLab = () => item && run(() => api.practiceCheckLab(sessionId, item.id));
  const setupTask = () => item && run(async () => (await api.practiceSetupTask(sessionId, item.id), onTab('lab')));
  const openLab = () =>
    item?.lab &&
    run(async () => {
      await api.labDeploy(sessionId, item.lab!);
      if (item.task) await api.practiceSetupTask(sessionId, item.id);
      onTab('lab');
    });

  // Keys: 1-4 pick an option, Enter goes to the next item once answered.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (item?.type === 'mcq' && !result && /^[1-9]$/.test(e.key)) {
        const i = Number(e.key) - 1;
        if (item.options && i < item.options.length) answer(i);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!p) return <div className="empty">Open a module from the course menu to practice.</div>;

  const labOpen = item?.type === 'lab' && pane.lab?.id === item.lab && !!pane.lab?.deployedAt;
  const taskReady = !item?.task || p.taskReady === item.id;
  const answered = !!result && result.correct !== null;

  return (
    <div className="practice">
      <StepBar pane={pane} at="practice" busy={busy} onTab={onTab} onAsk={onAsk} />
      <ModuleProgressBar pane={pane} onLevel={(l) => run(() => api.practiceLevel(sessionId, l))} />

      {p.needsTutor && (
        <div className="practice-note">
          You have worked through every item in this module for today. Come back tomorrow to repeat the ones you missed, or ask the tutor about anything that is still unclear.
        </div>
      )}

      {!item ? (
        <div className="empty">
          <button className="btn" onClick={next} disabled={pending}>
            Start practicing
          </button>
        </div>
      ) : (
        <div className={`practice-card ${result ? (result.correct === true ? 'right' : result.correct === false ? 'wrong' : 'waiting') : ''}`}>
          <div className="pc-head">
            <span className={`type-tag t-${item.type}`}>{TYPE_LABEL[item.type]}</span>
            {item.byTutor && <span className="muted small">written by your tutor</span>}
            {item.level && <span className="level-tag">Level {item.level}</span>}
            {item.of && item.of > 1 && <span className="level-tag step-tag">Step {item.step} of {item.of}</span>}
            {item.id.startsWith('gen:') && <span className="muted small">{item.type === 'lab' ? 'generated lab' : 'drill'}</span>}
          </div>
          <div className="pc-prompt">{md(item.prompt)}</div>
          {item.askSure && !answered && (
            <label className="pc-sure small">
              <input type="checkbox" checked={unsure} onChange={(e) => setUnsure(e.target.checked)} /> I'm not sure (guessing)
            </label>
          )}

          {item.type === 'mcq' && (
            <div className="pc-options">
              {item.options!.map((o, i) => {
                const chosen = result?.answer === o;
                const right = result && result.expected === o;
                return (
                  <button
                    key={i}
                    className={`pc-option ${right ? 'right' : ''} ${chosen && !right ? 'wrong' : ''}`}
                    disabled={answered || pending}
                    onClick={() => answer(i)}
                  >
                    <span className="opt-key">{i + 1}</span>
                    <span>{mdInline(o)}</span>
                  </button>
                );
              })}
            </div>
          )}

          {item.type === 'multi' && (
            <div className="pc-multi">
              <MultiInput
                options={item.options!}
                n={pickCount(item.prompt)}
                value={answered ? parseIdxFromText(item.options!, result!.answer) : picks}
                onChange={setPicks}
                disabled={answered || pending}
                right={answered ? new Set((result!.expected ?? '').split(' + ')) : undefined}
              />
              {!answered && (
                <button className="btn" disabled={picks.length !== pickCount(item.prompt) || pending} onClick={() => answer(picks.join(','))}>
                  Check
                </button>
              )}
            </div>
          )}

          {item.type === 'match' && (
            <div className="pc-match">
              <MatchInput
                lefts={item.lefts!}
                options={item.options!}
                value={picks}
                onChange={setPicks}
                disabled={answered || pending}
                expected={answered ? (result!.expected ?? '').split('; ').map((x) => x.split(' → ').slice(1).join(' → ')) : undefined}
              />
              {!answered && (
                <button className="btn" disabled={picks.some((x) => x < 0) || pending} onClick={() => answer(picks.join(','))}>
                  Check
                </button>
              )}
            </div>
          )}

          {item.type === 'order' && (
            <div className="pc-order">
              <OrderInput
                options={item.options!}
                value={picks}
                onChange={setPicks}
                disabled={answered || pending}
                expected={answered ? (result!.expected ?? '').split(' → ') : undefined}
              />
              {!answered && (
                <button className="btn" disabled={pending} onClick={() => answer(picks.join(','))}>
                  Check
                </button>
              )}
            </div>
          )}

          {item.type === 'short' && (
            <form
              className="pc-short"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim() && !answered) answer(text.trim());
              }}
            >
              <input
                ref={input}
                className="mono"
                value={answered ? result!.answer ?? text : text}
                onChange={(e) => setText(e.target.value)}
                disabled={answered || pending}
                placeholder={item.kind === 'list' ? 'Comma separated' : 'Your answer'}
                autoComplete="off"
                spellCheck={false}
              />
              {!answered && (
                <button className="btn" disabled={!text.trim() || pending}>
                  Check
                </button>
              )}
            </form>
          )}

          {item.type === 'free' && (
            <div className="pc-free">
              <textarea
                ref={input}
                rows={4}
                value={result ? result.answer ?? '' : text}
                onChange={(e) => setText(e.target.value)}
                disabled={!!result || pending}
                placeholder={tutor ? 'Explain in your own words. The tutor grades it.' : 'Explain in your own words, then compare with the model answer.'}
              />
              {!result && (
                <button className="btn" disabled={!text.trim() || pending || busy} onClick={() => answer(text.trim())} title={busy ? 'Wait for the tutor to finish' : ''}>
                  {tutor ? 'Send to tutor' : 'Show the model answer'}
                </button>
              )}
              {result?.correct === null && tutor && <div className="muted small">Waiting for the tutor to grade your answer…</div>}
              {result?.correct === null && !tutor && (
                <div className="pc-selfgrade">
                  <div className="pc-rubric">
                    <b>Model answer</b>
                    <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{result.expected ?? ''}</ReactMarkdown></div>
                  </div>
                  <div className="muted small">Did your answer cover these points? Be honest: it decides when this comes back.</div>
                  <div className="pc-buttons">
                    <button className="btn" disabled={pending} onClick={() => selfGrade(true)}>I got it</button>
                    <button className="btn ghost" disabled={pending} onClick={() => selfGrade(false)}>I missed some of it</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {item.type === 'lab' && (
            <div className="pc-lab">
              <ul className="checks">
                {item.checks?.map((c, i) => {
                  const r = result?.checks?.[i];
                  return (
                    <li key={i} className={r ? (r.ok ? 'ok' : 'bad') : ''}>
                      <span className="check-mark">{r ? (r.ok ? '✓' : '✗') : '○'}</span>
                      <span>{c.label}</span>
                      {r && !r.ok && r.found && <div className="check-found">{mdInline(r.found)}</div>}
                      {r && !r.ok && r.output && (
                        <details>
                          <summary>output</summary>
                          <pre>{r.output}</pre>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
              {result?.tips && result.tips.length > 0 && <LabTips tips={result.tips} />}
              <div className="pc-buttons">
                {!labOpen ? (
                  <button className="btn" onClick={openLab} disabled={pending}>
                    {pending ? (item.task ? 'Starting the cluster (first time: a few minutes)…' : 'Starting lab…') : 'Open the lab'}
                  </button>
                ) : !taskReady ? (
                  <button className="btn" onClick={setupTask} disabled={pending} title="Resets the cluster's earlier task changes and prepares this task">
                    {pending ? 'Setting up the task…' : 'Set up this task'}
                  </button>
                ) : (
                  <>
                    <button className="btn ghost" onClick={() => onTab('lab')}>
                      Go to terminals
                    </button>
                    {result?.correct !== true && (
                      <button className="btn" onClick={checkLab} disabled={pending}>
                        {pending ? 'Checking…' : 'Check my work'}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {item.hints?.length ? (
            <div className="pc-hints">
              {item.hints.slice(0, hints).map((h, i) => (
                <div key={i} className="hint">
                  {md(h)}
                </div>
              ))}
              {hints < item.hints.length && !answered && (
                <button className="link-btn" onClick={() => setHints(hints + 1)}>
                  Show a hint ({hints + 1}/{item.hints.length})
                </button>
              )}
            </div>
          ) : null}

          {error && <div className="pc-error" role="alert">{error}</div>}

          {answered && (
            <div className="pc-result">
              <div className="verdict" role="status">
                {result!.correct ? 'Right.' : item.type === 'lab' ? 'Not yet: fix what failed and check again.' : 'Not quite.'}
                {!result!.correct && result!.expected && item.type !== 'mcq' && item.type !== 'multi' && item.type !== 'match' && item.type !== 'order' && (
                  <>
                    {' '}
                    Expected <code>{result!.expected}</code>.
                  </>
                )}
              </div>
              {result!.note && !result!.correct && (
                <div className="pc-note">
                  <strong>About your pick:</strong> {md(result!.note)}
                </div>
              )}
              {result!.feedback && <div className="feedback">{md(result!.feedback)}</div>}
              {result!.explain && (result!.correct !== false || item.type !== 'lab') && <div className="explain">{md(result!.explain)}</div>}
              {result!.notes && result!.notes.length > 0 && (
                <details className="pc-notes">
                  <summary>Why the other options are wrong</summary>
                  <ul>
                    {result!.notes.map((n) => (
                      <li key={n.option}>
                        <strong>{n.option}</strong>: {n.note}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {result!.read && !result!.correct && (
                <div className="pc-read small">
                  Read again: <button className="link-btn" onClick={() => onTab('read')}>{result!.read}</button>
                  {result!.sure === true && <span className="muted"> · You were sure, so this one comes back soon.</span>}
                </div>
              )}
              <div className="pc-buttons">
                {tutor && <button
                  className="btn ghost"
                  disabled={busy}
                  onClick={() =>
                    onAsk(`[practice-help ${item.id}] Can we go over this one? "${item.prompt.slice(0, 200)}"${result!.answer ? ` I answered: ${result!.answer}.` : ''}`)
                  }
                >
                  Discuss with the tutor
                </button>}
                {(item.type !== 'lab' || result!.correct) && (
                  <button ref={nextBtn} className="btn" onClick={next} disabled={pending}>
                    Next →
                  </button>
                )}
                {item.type === 'lab' && !result!.correct && (
                  <button className="btn ghost" onClick={skip} disabled={pending}>
                    Skip for now
                  </button>
                )}
              </div>
            </div>
          )}
          {!answered && item.type !== 'lab' && (
            <div className="pc-skip">
              <button className="link-btn muted" onClick={skip} disabled={pending}>
                Skip
              </button>
            </div>
          )}
          {!answered && item.type === 'lab' && (
            <div className="pc-skip">
              <button className="link-btn muted" onClick={skip} disabled={pending}>
                Skip this lab for now
              </button>
            </div>
          )}
        </div>
      )}
      {p.topology && item && (
        <details className="practice-map" open={localStorage.getItem('labpane.practiceMap') === '1' || item.type === 'lab'} onToggle={(e) => localStorage.setItem('labpane.practiceMap', (e.target as HTMLDetailsElement).open ? '1' : '0')}>
          <summary>Map</summary>
          <MiniMap key={p.topology.id} topo={p.topology} onOpen={() => run(() => api.practiceShowTopology(sessionId))} />
        </details>
      )}
    </div>
  );
}

/** Compact version of the current lab item, shown above the terminals so the learner can check without leaving the Lab tab. */
export function LabTaskStrip({ sessionId, pane, onTab, onNextTask }: { sessionId: string; pane: PaneState; onTab: (t: PaneState['activeTab']) => void; onNextTask?: () => void }) {
  const item = pane.practice?.item;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState(true);
  if (!item || item.type !== 'lab' || item.lab !== pane.lab?.id) return null;
  const result = pane.practice?.result?.itemId === item.id ? pane.practice.result : undefined;
  const go = async (fn: () => Promise<unknown>) => {
    setPending(true);
    setError(undefined);
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setPending(false);
    }
  };
  return (
    <div className={`lab-practice ${result?.correct ? 'right' : result ? 'wrong' : ''}`}>
      <div className="lp-head">
        <button className="link-btn" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? '▾' : '▸'} Lab task
        </button>
        <span className="lp-checks">
          {item.checks?.map((c, i) => {
            const r = result?.checks?.[i];
            return (
              <span key={i} className={r ? (r.ok ? 'ok' : 'bad') : ''} title={c.label}>
                {r ? (r.ok ? '✓' : '✗') : '○'}
              </span>
            );
          })}
        </span>
        {result?.correct ? (
          onNextTask ? (
            <span className="lp-next">
              <button className="btn small ghost" disabled={pending} onClick={() => go(async () => (await api.practiceNext(sessionId), onTab('practice')))}>
                Back to questions
              </button>
              <button className="btn small" disabled={pending} onClick={onNextTask}>
                Next lab task →
              </button>
            </span>
          ) : (
            <button className="btn small" disabled={pending} onClick={() => go(async () => (await api.practiceNext(sessionId), onTab('practice')))}>
              Next item →
            </button>
          )
        ) : item.task && pane.practice?.taskReady !== item.id ? (
          <button className="btn small" disabled={pending} onClick={() => go(() => api.practiceSetupTask(sessionId, item.id))}>
            {pending ? 'Setting up…' : 'Set up this task'}
          </button>
        ) : (
          <button className="btn small" disabled={pending} onClick={() => go(() => api.practiceCheckLab(sessionId, item.id))}>
            {pending ? 'Checking…' : 'Check my work'}
          </button>
        )}
      </div>
      {open && (
        <div className="lp-body">
          {md(item.prompt)}
          {result?.checks && (
            <ul className="checks">
              {result.checks.map((r, i) => (
                <li key={i} className={r.ok ? 'ok' : 'bad'}>
                  <span className="check-mark">{r.ok ? '✓' : '✗'}</span> {r.label}
                  {!r.ok && r.found && <div className="check-found">{mdInline(r.found)}</div>}
                </li>
              ))}
            </ul>
          )}
          {result?.tips && result.tips.length > 0 && <LabTips tips={result.tips} />}
        </div>
      )}
      {error && <div className="pc-error">{error}</div>}
    </div>
  );
}

/** Review notes after a passed lab task: what a colleague would point out in the config. */
function LabTips({ tips }: { tips: string[] }) {
  return (
    <div className="lab-tips">
      <b>Passed. Tips from a review of your config:</b>
      <ul>
        {tips.map((t, i) => (
          <li key={i}>{mdInline(t)}</li>
        ))}
      </ul>
    </div>
  );
}

/** The picked options back from the answer text "A + B". */
function parseIdxFromText(options: string[], answer?: string) {
  return (answer ?? '')
    .split(' + ')
    .map((o) => options.indexOf(o))
    .filter((i) => i >= 0);
}
