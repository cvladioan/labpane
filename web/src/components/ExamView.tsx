import { trackInfo } from '../tracks';
import { MatchInput, MultiInput, OrderInput, parseIdx, pickCount } from './ItemInputs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type ExamResult, type ExamState, type ExamSummary } from '../api';
import { userKey } from '../me';

import { md, mdInline } from '../md';

const SIZES = [
  { n: 20, label: 'Quick', note: '20 questions · 24 min' },
  { n: 50, label: 'Half', note: '50 questions · 60 min' },
  { n: 100, label: 'Full', note: '100 questions · 120 min, like the real exam' },
];
const pct = (x: number) => `${Math.round(x * 100)}%`;
const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

/** Timed mock exam across the whole course: start screen, the exam itself, then results with a per-domain score. */
export function ExamView(props: { onOpenModule: (moduleId: string) => void }) {
  const [history, setHistory] = useState<ExamSummary[]>([]);
  const [exam, setExam] = useState<ExamState | null>(null);
  const [result, setResult] = useState<ExamResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();

  const loadHistory = useCallback(() => api.exams().then(setHistory).catch(() => {}), []);
  useEffect(() => {
    loadHistory();
    // Resume an unfinished exam after a reload.
    const open = localStorage.getItem(userKey('labpane.exam'));
    if (open) api.exam(open).then((e) => (e.result ? (setExam(e), setResult(e.result)) : setExam(e))).catch(() => localStorage.removeItem(userKey('labpane.exam')));
  }, [loadHistory]);

  const start = async (n: number) => {
    setBusy(true);
    setErr(undefined);
    try {
      const e = await api.examStart(n);
      localStorage.setItem(userKey('labpane.exam'), e.id);
      setResult(null);
      setExam(e);
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  };
  const finish = async (answers: Record<string, string | number>) => {
    if (!exam) return;
    setBusy(true);
    try {
      const r = await api.examSubmit(exam.id, answers);
      localStorage.removeItem(userKey('labpane.exam'));
      setResult(r);
      loadHistory();
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    localStorage.removeItem(userKey('labpane.exam'));
    setExam(null);
    setResult(null);
    loadHistory();
  };

  if (exam && result) return <ExamResults exam={exam} result={result} onClose={close} onOpenModule={props.onOpenModule} />;
  if (exam) return <ExamRunner exam={exam} busy={busy} onFinish={finish} />;
  return (
    <div className="exam">
      <div className="exam-start">
        <span className="reading-kicker">Mock exam · {trackInfo().exam}</span>
        <h2>Test yourself against the clock</h2>
        <p className="muted">
          Questions from every chapter, weighted like Cisco's blueprint: infrastructure 25%, switching 25%, routing 20%, services and
          security 20%, AI and operations 10%. No feedback until you finish. You can flag a question and come back to it (the real exam does
          not let you go back, so try to answer in order). Your answers also count as practice in each module.
        </p>
        <div className="exam-sizes">
          {SIZES.map((s) => (
            <button key={s.n} className="exam-size" disabled={busy} onClick={() => start(s.n)}>
              <b>{s.label}</b>
              <span>{s.note}</span>
            </button>
          ))}
        </div>
        {err && <p className="error">{err}</p>}
        <p className="muted small">Aim for 85% or more. Cisco does not publish the pass mark; most people estimate it around 82%.</p>
      </div>
      {history.length > 0 && (
        <div className="exam-history">
          <h3>Past exams</h3>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Questions</th>
                <th>Score</th>
                <th>By area</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id}>
                  <td>{new Date(h.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  <td>{h.size}</td>
                  <td className={h.score === undefined ? 'muted' : h.score >= 0.85 ? 'good' : 'bad'}>{h.score === undefined ? 'not finished' : pct(h.score)}</td>
                  <td className="muted small">{h.domains?.map((d) => `${d.id}: ${d.total ? pct(d.correct / d.total) : '-'}`).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ExamRunner(props: { exam: ExamState; busy: boolean; onFinish: (a: Record<string, string | number>) => void }) {
  const { exam, busy, onFinish } = props;
  const [answers, setAnswers] = useState<Record<string, string | number>>(exam.answers ?? {});
  const [i, setI] = useState(() => Math.max(0, exam.items.findIndex((it) => answers[it.id] === undefined)));
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const deadline = useMemo(() => new Date(exam.startedAt).getTime() + exam.durationSec * 1000, [exam]);
  const [now, setNow] = useState(Date.now());
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const left = (deadline - now) / 1000;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // Autosave every few seconds of change.
  useEffect(() => {
    const t = setTimeout(() => api.examSave(exam.id, answers).catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [answers, exam.id]);
  // Time is up: hand it in.
  const handedIn = useRef(false);
  useEffect(() => {
    if (left <= 0 && !handedIn.current) {
      handedIn.current = true;
      onFinish(answersRef.current);
    }
  }, [left, onFinish]);

  const it = exam.items[Math.min(i, exam.items.length - 1)];
  const answered = Object.keys(answers).filter((k) => answers[k] !== '' && answers[k] !== undefined).length;
  const set = (v: string | number) => setAnswers((a) => ({ ...a, [it.id]: v }));
  const go = (n: number) => setI(Math.max(0, Math.min(exam.items.length - 1, n)));
  const [confirming, setConfirming] = useState(false);
  const missing = exam.items.length - answered;
  const submit = () => {
    if (missing > 0 && !confirming) return setConfirming(true);
    onFinish(answers);
  };
  const firstOpen = exam.items.findIndex((x) => answers[x.id] === undefined || answers[x.id] === '');

  return (
    <div className="exam running">
      <div className="exam-bar">
        <span className="exam-q">
          Question {i + 1} of {exam.items.length}
        </span>
        {it.testlet && (
          <span className="exam-testlet" title="One scenario with several linked questions, like a testlet on the real exam">
            Scenario, part {it.step} of {it.of}
          </span>
        )}
        <span className="muted small">{answered} answered</span>
        <span className={`exam-timer ${left < 300 ? 'low' : ''}`}>⏱ {mmss(left)}</span>
        <button className="btn small" disabled={busy} onClick={submit}>
          Finish exam
        </button>
      </div>
      {confirming && missing > 0 && (
        <div className="exam-confirm" role="alertdialog" aria-label="Finish the exam?">
          <span>
            {answered === 0
              ? `You haven't answered any of the ${exam.items.length} questions yet. Unanswered questions count as wrong.`
              : `${missing} question${missing > 1 ? 's are' : ' is'} still unanswered and will count as wrong.`}
          </span>
          <button
            className="btn small"
            autoFocus
            onClick={() => {
              setConfirming(false);
              if (firstOpen >= 0) go(firstOpen);
            }}
          >
            {answered === 0 ? 'Keep going' : 'Go to the first unanswered'}
          </button>
          <button className="btn small ghost" disabled={busy} onClick={() => onFinish(answers)}>
            Finish anyway
          </button>
        </div>
      )}
      <div className="exam-grid">
        {exam.items.map((x, k) => (
          <button
            key={x.id}
            className={`exam-dot ${x.testlet ? 'tl' : ''} ${x.testlet && x.testlet !== exam.items[k - 1]?.testlet ? 'tl-start' : ''} ${k === i ? 'on' : ''} ${answers[x.id] !== undefined && answers[x.id] !== '' ? 'done' : ''} ${flags[x.id] ? 'flag' : ''}`}
            onClick={() => go(k)}
            title={`Question ${k + 1}`}
          >
            {k + 1}
          </button>
        ))}
      </div>
      <div className="practice-card exam-card" key={it.id}>
        <div className="exam-prompt md">{md(it.prompt)}</div>
        {it.type === 'multi' ? (
          <MultiInput options={it.options!} n={pickCount(it.prompt)} value={parseIdx(answers[it.id])} onChange={(v) => set(v.join(','))} />
        ) : it.type === 'match' ? (
          <MatchInput
            lefts={it.lefts!}
            options={it.options!}
            value={answers[it.id] !== undefined && answers[it.id] !== '' ? parseIdx(answers[it.id]) : it.lefts!.map(() => -1)}
            onChange={(v) => set(v.join(','))}
          />
        ) : it.type === 'order' ? (
          <OrderInput
            options={it.options!}
            value={answers[it.id] !== undefined && answers[it.id] !== '' ? parseIdx(answers[it.id]) : it.options!.map((_, k) => k)}
            onChange={(v) => set(v.join(','))}
          />
        ) : it.type === 'mcq' ? (
          <div className="pc-options">
            {it.options!.map((o, k) => (
              <button key={k} className={`pc-option ${answers[it.id] === k ? 'picked' : ''}`} onClick={() => set(k)}>
                <span className="opt-key">{String.fromCharCode(65 + k)}</span>
                <span>{mdInline(o)}</span>
              </button>
            ))}
          </div>
        ) : (
          <input
            className="exam-input"
            autoFocus
            placeholder={it.kind === 'ip' ? 'e.g. 192.168.1.1' : 'Type your answer'}
            value={String(answers[it.id] ?? '')}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && go(i + 1)}
          />
        )}
        <div className="exam-nav">
          <button className="btn ghost small" disabled={i === 0} onClick={() => go(i - 1)}>
            ← Back
          </button>
          <button className={`btn ghost small ${flags[it.id] ? 'flagged' : ''}`} onClick={() => setFlags((f) => ({ ...f, [it.id]: !f[it.id] }))}>
            {flags[it.id] ? '⚑ Flagged' : '⚐ Flag for later'}
          </button>
          {i < exam.items.length - 1 ? (
            <button className="btn small" onClick={() => go(i + 1)}>
              Next →
            </button>
          ) : (
            <button className="btn small" disabled={busy} onClick={submit}>
              Finish exam
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ExamResults(props: { exam: ExamState; result: ExamResult; onClose: () => void; onOpenModule: (m: string) => void }) {
  const { result, onClose, onOpenModule } = props;
  const [filter, setFilter] = useState<'wrong' | 'all'>('wrong');
  const list = result.review.filter((r) => filter === 'all' || !r.correct);
  const pass = result.score >= result.target;
  return (
    <div className="exam">
      <div className="exam-result-head">
        <div className={`exam-score ${pass ? 'good' : 'bad'}`}>{pct(result.score)}</div>
        <div>
          <h2>{pass ? 'Exam-ready on this run' : 'Not there yet'}</h2>
          <p className="muted">
            {result.correct} of {result.total} right. Target: {pct(result.target)} or more.
          </p>
        </div>
        <button className="btn ghost small" onClick={onClose}>
          Back to mock exams
        </button>
      </div>
      <div className="exam-domains">
        {result.domains.map((d) => {
          const p = d.total ? d.correct / d.total : 0;
          return (
            <div key={d.id} className="exam-domain">
              <div className="exam-domain-name">
                <span>
                  {d.id}. {d.name}
                </span>
                <span className="muted small">{pct(d.weight)} of the exam</span>
              </div>
              <div className="exam-bar-track">
                <div className={`exam-bar-fill ${p >= result.target ? 'good' : p >= 0.7 ? 'mid' : 'bad'}`} style={{ width: pct(p) }} />
                <div className="exam-bar-target" style={{ left: pct(result.target) }} />
              </div>
              <span className="exam-domain-pct">
                {d.total ? pct(p) : '-'} <span className="muted small">({d.correct}/{d.total})</span>
              </span>
            </div>
          );
        })}
      </div>
      {result.weakest.length > 0 && (
        <div className="exam-weak">
          <h3>Study these next</h3>
          <div className="exam-weak-list">
            {result.weakest.map((w) => (
              <button key={w.module} className="exam-weak-item" onClick={() => onOpenModule(w.module)}>
                <b>{w.title}</b>
                <span className="muted small">
                  {w.correct}/{w.total} right · open the module
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="exam-review">
        <div className="exam-review-head">
          <h3>Review</h3>
          <div className="seg">
            <button className={filter === 'wrong' ? 'on' : ''} onClick={() => setFilter('wrong')}>
              Wrong ({result.review.filter((r) => !r.correct).length})
            </button>
            <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
              All ({result.review.length})
            </button>
          </div>
        </div>
        {list.map((r, k) => (
          <div key={r.id + k} className={`exam-review-item ${r.correct ? 'right' : 'wrong'}`}>
            <div className="muted small">
              {r.moduleTitle}
              {r.testlet && ` · scenario, part ${r.testlet.step} of ${r.testlet.of}`}
            </div>
            <div className="exam-prompt md">{md(r.prompt)}</div>
            <div className="exam-answers">
              <span className={r.correct ? 'good' : 'bad'}>Your answer: {r.given === undefined || r.given === '' ? '(none)' : String(r.given)}</span>
              {!r.correct && <span className="good">Right answer: {r.expected}</span>}
            </div>
            {r.explain && <div className="muted small md">{md(r.explain)}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
