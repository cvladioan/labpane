import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type ProveAnswers, type ProveRun, type ProveStatus } from '../api';
import type { PaneState } from '../types';
import { useTutor } from '../me';
import { md, mdInline } from '../md';
import { MatchInput, MultiInput, OrderInput, parseIdx, pickCount } from './ItemInputs';

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' }) : '');
const when = (iso: string) =>
  new Date(iso).toLocaleString([], {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
const VERDICT = {
  proven: { label: 'Sure and right', cls: 'good' },
  guess: { label: 'Right, not sure', cls: 'mid' },
  misconception: { label: 'Sure but wrong', cls: 'bad' },
  gap: { label: 'Wrong, not sure', cls: 'bad' },
} as const;

/** The module's last gate: unseen questions, sure-only scoring, explain-why, incidents, and a re-check two weeks later. */
export function ProveView(props: { module: string; onTab: (t: PaneState['activeTab']) => void }) {
  const { module, onTab } = props;
  const tutor = useTutor();
  const [st, setSt] = useState<ProveStatus | null>(null);
  const [run, setRun] = useState<ProveRun | null>(null);
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await api.proveStatus(module);
      setSt(s);
      const last = s.openRun ?? s.runs[s.runs.length - 1]?.id;
      setRun(last ? await api.proveRun(last) : null);
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    }
  }, [module]);
  useEffect(() => {
    setSt(null);
    setRun(null);
    load();
  }, [load]);
  // The tutor grades a teach-back in another session: look again when the learner comes back here.
  useEffect(() => {
    if (run?.status !== 'tutor') return;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [run?.status, load]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(undefined);
    try {
      await fn();
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  };
  const start = () => act(async () => setRun(await api.proveStart(module)));

  if (!st) return <div className="empty">{err ?? 'Loading…'}</div>;
  if (run && run.status === 'open')
    return (
      <ProveRunner run={run} busy={busy} onSubmit={(a) => act(async () => (setRun(await api.proveSubmit(run.id, a)), setSt(await api.proveStatus(module))))} />
    );

  const steps = [
    {
      ok: st.learned,
      title: 'Every item right once, 85% on your last 20',
      note: st.learned ? 'done' : 'on the Practice tab',
    },
    {
      ok: st.mastered,
      title: 'The 3-day check',
      note: st.mastered ? 'passed' : 'see Progress',
    },
    {
      ok: st.passed,
      title: `Prove it: ${st.rule.auto} unseen questions, ${st.rule.pass} sure and right, then explain why`,
      note: st.passed ? `passed ${date(st.passedAt)}` : st.openRun ? 'in progress' : st.runs.length ? `${st.runs.filter((r) => r.status === 'done').length} tries so far` : 'not taken yet',
    },
    {
      ok: st.incidents.ok,
      title: st.incidents.need ? `Solve ${st.incidents.need} incident${st.incidents.need > 1 ? 's' : ''} with at most ${st.rule.maxHints} hint` : 'Incidents',
      note: st.incidents.need ? `${st.incidents.have}/${st.incidents.need}` : 'none in this module',
      go: st.incidents.need && !st.incidents.ok ? () => onTab('incidents') : undefined,
    },
    {
      ok: st.retained,
      title: `Pass it again ${st.rule.retainDays} days later`,
      note: st.retained ? 'retained' : st.retainDue ? `opens ${date(st.retainDue)}` : 'after you pass',
    },
  ];
  const badge = st.retained ? 'Retained' : st.proven ? 'Proven' : null;

  return (
    <div className="prove">
      <div className="prove-head">
        <span className="reading-kicker">Prove it</span>
        <h3>Do you really understand this module?</h3>
        {badge && <span className={`prove-badge ${st.retained ? 'retained' : 'proven'}`}>★ {badge}</span>}
      </div>
      <p className="muted small">
        Practice shows you can answer the bank. This check uses questions you have never seen, counts only answers you were sure of, and asks you to explain in
        your own words. The incidents show you can find a fault yourself. Passing again two weeks later shows it stuck.
      </p>
      <ol className="mp-path prove-path">
        {steps.map((s, k) => (
          <li key={k} className={`mp-step ${s.ok ? 'ok' : ''}`}>
            <span className="mp-sn">{s.ok ? '✓' : k + 1}</span>
            <span>
              {s.title}
              <span className="muted small"> · {s.note}</span>
              {s.go && (
                <button className="link-btn" onClick={s.go}>
                  Open incidents →
                </button>
              )}
            </span>
          </li>
        ))}
      </ol>

      {run && run.status !== 'open' && <ProveResultView run={run} tutor={tutor} busy={busy} act={act} setRun={setRun} reload={load} />}

      <div className="prove-start">
        {st.canStart ? (
          <button className="btn" disabled={busy} onClick={start}>
            {st.passed ? 'Take the re-check' : run ? 'Try again' : 'Start Prove it'}
          </button>
        ) : (
          st.reason && (
            <p className="muted">{st.cooldownUntil ? `Go over what you missed first. You can try again from ${when(st.cooldownUntil)}.` : st.reason}</p>
          )
        )}
        {st.canStart && (
          <p className="muted small">
            About 15 minutes. {st.rule.auto} questions and 2 short explanations. No feedback until you hand it in. If it doesn't go well, you can try again
            after {st.rule.cooldownHours} hours, with different questions.
          </p>
        )}
      </div>
      {err && <p className="error">{err}</p>}
    </div>
  );
}

function ProveRunner(props: { run: ProveRun; busy: boolean; onSubmit: (a: ProveAnswers) => void }) {
  const { run, busy, onSubmit } = props;
  const [a, setA] = useState<ProveAnswers>(() => ({
    answers: { ...run.saved.answers },
    sure: { ...run.saved.sure },
    explain: { ...run.saved.explain },
  }));
  const [i, setI] = useState(0);
  const aRef = useRef(a);
  aRef.current = a;
  useEffect(() => {
    const t = setTimeout(() => api.proveSave(run.id, aRef.current).catch(() => {}), 1200);
    return () => clearTimeout(t);
  }, [a, run.id]);
  const it = run.items[i];
  const isAnswered = (x: ProveRun['items'][number]) =>
    x.explainWhy ? (a.explain[x.id] ?? '').trim().length >= 20 : a.answers[x.id] !== undefined && a.answers[x.id] !== '' && a.sure[x.id] !== undefined;
  const open = run.items.filter((x) => !isAnswered(x)).length;
  const set = (v: string | number) => setA((p) => ({ ...p, answers: { ...p.answers, [it.id]: v } }));
  const autos = run.items.filter((x) => !x.explainWhy).length;

  return (
    <div className="exam running prove-run">
      <div className="exam-bar">
        <span className="exam-q">{it.explainWhy ? `Explain ${i - autos + 1} of ${run.items.length - autos}` : `Question ${i + 1} of ${autos}`}</span>
        <span className="muted small">
          {run.items.length - open} of {run.items.length} done
        </span>
        <button
          className="btn small"
          disabled={busy || open > 0}
          title={open ? 'Answer everything first, with sure / not sure on each question' : ''}
          onClick={() => onSubmit(a)}
        >
          Hand it in
        </button>
      </div>
      <div className="exam-grid">
        {run.items.map((x, k) => (
          <button
            key={x.id}
            className={`exam-dot ${k === i ? 'on' : ''} ${isAnswered(x) ? 'done' : ''} ${x.explainWhy ? 'tl' : ''}`}
            onClick={() => setI(k)}
            title={x.explainWhy ? 'Explain' : `Question ${k + 1}`}
          >
            {x.explainWhy ? '✎' : k + 1}
          </button>
        ))}
      </div>
      <div className="practice-card exam-card" key={it.id}>
        <div className="exam-prompt md">{md(it.prompt)}</div>
        {it.explainWhy ? (
          <>
            <textarea
              className="prove-explain"
              rows={7}
              placeholder="Explain it in your own words, as if to a colleague. Say why, not just what."
              value={a.explain[it.id] ?? ''}
              onChange={(e) =>
                setA((p) => ({
                  ...p,
                  explain: { ...p.explain, [it.id]: e.target.value },
                }))
              }
            />
            <span className="muted small">{(a.explain[it.id] ?? '').trim().length < 20 ? 'A few sentences at least.' : ' '}</span>
          </>
        ) : (
          <>
            <Answer it={it} value={a.answers[it.id]} onChange={set} onEnter={() => setI(Math.min(run.items.length - 1, i + 1))} />
            <div className="prove-sure" role="radiogroup" aria-label="How sure are you?">
              <span className="muted small">How sure are you?</span>
              <button
                role="radio"
                aria-checked={a.sure[it.id] === true}
                className={`chip ${a.sure[it.id] === true ? 'on' : ''}`}
                onClick={() => setA((p) => ({ ...p, sure: { ...p.sure, [it.id]: true } }))}
              >
                Sure
              </button>
              <button
                role="radio"
                aria-checked={a.sure[it.id] === false}
                className={`chip ${a.sure[it.id] === false ? 'on' : ''}`}
                onClick={() => setA((p) => ({ ...p, sure: { ...p.sure, [it.id]: false } }))}
              >
                Not sure
              </button>
              <span className="muted small">Only sure answers count. Be honest: a lucky guess is not understanding.</span>
            </div>
          </>
        )}
        <div className="exam-nav">
          <button className="btn ghost small" disabled={i === 0} onClick={() => setI(i - 1)}>
            ← Back
          </button>
          {i < run.items.length - 1 ? (
            <button className="btn small" onClick={() => setI(i + 1)}>
              Next →
            </button>
          ) : (
            <button className="btn small" disabled={busy || open > 0} onClick={() => onSubmit(a)}>
              Hand it in
            </button>
          )}
        </div>
        {open > 0 && i === run.items.length - 1 && (
          <p className="muted small">{open} still open: each question needs an answer and sure / not sure, each explanation a few sentences.</p>
        )}
      </div>
    </div>
  );
}

function Answer(props: { it: ProveRun['items'][number]; value: string | number | undefined; onChange: (v: string | number) => void; onEnter: () => void }) {
  const { it, value, onChange, onEnter } = props;
  const has = value !== undefined && value !== '';
  if (it.type === 'multi') return <MultiInput options={it.options!} n={pickCount(it.prompt)} value={parseIdx(value)} onChange={(v) => onChange(v.join(','))} />;
  if (it.type === 'match')
    return (
      <MatchInput lefts={it.lefts!} options={it.options!} value={has ? parseIdx(value) : it.lefts!.map(() => -1)} onChange={(v) => onChange(v.join(','))} />
    );
  if (it.type === 'order')
    return <OrderInput options={it.options!} value={has ? parseIdx(value) : it.options!.map((_, k) => k)} onChange={(v) => onChange(v.join(','))} />;
  if (it.type === 'mcq')
    return (
      <div className="pc-options">
        {it.options!.map((o, k) => (
          <button key={k} className={`pc-option ${value === k ? 'picked' : ''}`} onClick={() => onChange(k)}>
            <span className="opt-key">{String.fromCharCode(65 + k)}</span>
            <span>{mdInline(o)}</span>
          </button>
        ))}
      </div>
    );
  return (
    <input
      className="exam-input"
      autoFocus
      placeholder={it.kind === 'ip' ? 'e.g. 192.168.1.1' : 'Type your answer'}
      value={String(value ?? '')}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && onEnter()}
    />
  );
}

function ProveResultView(props: {
  run: ProveRun;
  tutor: boolean;
  busy: boolean;
  act: (fn: () => Promise<unknown>) => Promise<void>;
  setRun: (r: ProveRun) => void;
  reload: () => void;
}) {
  const { run, tutor, busy, act, setRun, reload } = props;
  const r = run.result!;
  const [ticks, setTicks] = useState<Record<string, boolean[]>>(() => Object.fromEntries(r.explain.map((e) => [e.id, e.points.map(() => false)])));
  const [show, setShow] = useState<'misses' | 'all'>('misses');
  const list = r.review.filter((x) => show === 'all' || x.verdict !== 'proven');
  const counts = {
    guess: r.review.filter((x) => x.verdict === 'guess').length,
    mis: r.review.filter((x) => x.verdict === 'misconception').length,
  };
  const head =
    run.status === 'done'
      ? run.passed
        ? 'Passed'
        : !r.autoPassed
          ? `Not yet: ${r.sureRight} of ${r.total} sure and right (${r.pass} needed)`
          : 'Not yet: the explanations missed key points'
      : `${r.sureRight} of ${r.total} sure and right. Now the explanations.`;

  return (
    <div className="prove-result">
      <div className={`prove-score ${run.status === 'done' ? (run.passed ? 'good' : 'bad') : 'mid'}`}>
        <b>{head}</b>
        <span className="muted small">
          {date(run.startedAt)} · {r.correct} right, {r.sureRight} of them sure
          {counts.guess > 0 && ` · ${counts.guess} right but unsure`}
          {counts.mis > 0 && ` · ${counts.mis} sure but wrong: these are the ones to fix first`}
        </span>
        {r.feedback && <div className="md small">{md(r.feedback)}</div>}
      </div>

      {run.status === 'explain' && (
        <div className="prove-grade">
          <h4>Check your explanations</h4>
          {tutor ? (
            <div className="prove-choice">
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    const { sessionId } = await api.proveTeachback(run.id);
                    window.dispatchEvent(
                      new CustomEvent('labpane:open-session', {
                        detail: sessionId,
                      }),
                    );
                  })
                }
              >
                Teach it back to the tutor
              </button>
              <span className="muted small">
                The tutor reads your answers, asks "why" follow-ups where something is missing, then records the result. Or tick the key points yourself below.
              </span>
            </div>
          ) : (
            <p className="muted small">
              Compare each answer with the key points. Tick only what you really said, in your own words. You need most of them, and at least one per answer.
            </p>
          )}
          {r.explain.map((e) => (
            <div key={e.id} className="prove-explain-card">
              <div className="exam-prompt md">{md(e.prompt)}</div>
              <blockquote className="prove-yours">{e.answer || '(empty)'}</blockquote>
              <ul className="prove-points">
                {e.points.map((p, k) => (
                  <li key={k}>
                    <label>
                      <input
                        type="checkbox"
                        checked={ticks[e.id]?.[k] ?? false}
                        onChange={(ev) =>
                          setTicks((t) => ({
                            ...t,
                            [e.id]: (t[e.id] ?? []).map((v, j) => (j === k ? ev.target.checked : v)),
                          }))
                        }
                      />
                      {mdInline(p)}
                    </label>
                  </li>
                ))}
              </ul>
              <details className="muted small">
                <summary>Model answer</summary>
                {md(e.rubric)}
              </details>
            </div>
          ))}
          <button className="btn" disabled={busy} onClick={() => act(async () => (setRun(await api.proveSelfGrade(run.id, ticks)), reload()))}>
            Done checking
          </button>
        </div>
      )}

      {run.status === 'tutor' && (
        <div className="prove-grade">
          <p>
            The tutor is checking your explanations in the <b>Prove it: {run.moduleTitle}</b> session. The result appears here when it is done.
          </p>
          <button className="btn small ghost" disabled={busy} onClick={() => act(async () => setRun(await api.proveSelfCheck(run.id)))}>
            Check it myself instead
          </button>
        </div>
      )}

      {run.status === 'done' && r.explain.some((e) => e.ticks) && (
        <div className="prove-explained">
          <h4>
            Your explanations
            {r.grader === 'tutor' ? ', checked by the tutor' : ''}
          </h4>
          {r.explain.map((e) => (
            <div key={e.id} className="prove-explain-card">
              <div className="exam-prompt md">{md(e.prompt)}</div>
              <ul className="prove-points">
                {e.points.map((p, k) => (
                  <li key={k} className={e.ticks?.[k] ? 'good' : 'bad'}>
                    {e.ticks?.[k] ? '✓' : '✗'} {mdInline(p)}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <div className="exam-review">
        <div className="exam-review-head">
          <h4>Questions</h4>
          <div className="seg">
            <button className={show === 'misses' ? 'on' : ''} onClick={() => setShow('misses')}>
              Not proven ({r.review.filter((x) => x.verdict !== 'proven').length})
            </button>
            <button className={show === 'all' ? 'on' : ''} onClick={() => setShow('all')}>
              All ({r.review.length})
            </button>
          </div>
        </div>
        {list.map((x) => (
          <div key={x.id} className={`exam-review-item ${x.correct ? 'right' : 'wrong'}`}>
            <span className={`prove-verdict ${VERDICT[x.verdict].cls}`}>{VERDICT[x.verdict].label}</span>
            <div className="exam-prompt md">{md(x.prompt)}</div>
            <div className="exam-answers">
              <span className={x.correct ? 'good' : 'bad'}>Your answer: {x.given ?? '(none)'}</span>
              {!x.correct && <span className="good">Right answer: {x.expected}</span>}
            </div>
            {x.explain && <div className="muted small md">{md(x.explain)}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
