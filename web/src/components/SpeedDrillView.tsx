import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { speedApi, type SpeedBatch, type SpeedKind, type SpeedResult } from '../api';
import './DailyView.css';
import './SpeedDrillView.css';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Speed drills: 20 quick subnetting questions against the clock; a run counts as a best only with 20/20. */
export function SpeedDrillView() {
  const [kinds, setKinds] = useState<SpeedKind[] | null>(null);
  const [batch, setBatch] = useState<SpeedBatch | null>(null);
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [miss, setMiss] = useState<string | null>(null); // expected answer after a wrong one; Enter continues
  const [start, setStart] = useState(0);
  const [now, setNow] = useState(0);
  const [result, setResult] = useState<SpeedResult | null>(null);
  const [err, setErr] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  const loadKinds = () => speedApi.kinds().then((r) => setKinds(r.kinds)).catch((e) => setErr(e.message));
  useEffect(() => void loadKinds(), []);
  useEffect(() => {
    if (!batch || result) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [batch, result]);
  useEffect(() => input.current?.focus(), [idx, batch, miss]);

  const begin = (kind: string) => {
    setErr(undefined);
    speedApi.batch(kind).then((b) => {
      setBatch(b); setIdx(0); setAnswers([]); setText(''); setMiss(null); setResult(null);
      setStart(Date.now()); setNow(Date.now());
    }).catch((e) => setErr(e.message));
  };

  const advance = (all: string[]) => {
    setText(''); setMiss(null);
    if (all.length < batch!.items.length) return setIdx(all.length);
    const secs = (Date.now() - start) / 1000;
    speedApi.result(batch!.kind, batch!.seed, all, secs).then((r) => (setResult(r), loadKinds())).catch((e) => setErr(e.message));
  };

  const submit = async () => {
    if (!batch) return;
    if (miss !== null) return advance(answers);
    const a = text.trim();
    if (!a) return;
    const all = [...answers, a];
    setAnswers(all);
    const r = await speedApi.check(batch.kind, batch.seed, idx, a).catch((e) => (setErr(e.message), null));
    if (!r) return;
    if (r.correct) advance(all);
    else setMiss(r.expected); // a miss shows the right answer; the clock keeps running
  };

  if (err && !kinds) return <div className="cards"><div className="error">{err}</div></div>;
  if (!kinds) return <div className="empty">Loading speed drills…</div>;

  if (!batch) {
    return (
      <div className="cards daily">
        <div className="cards-head">
          <div>
            <span className="reading-kicker">Speed drills</span>
            <h2>20 questions against the clock</h2>
          </div>
        </div>
        <p className="muted">Get all 20 right under the target time, again and again, until the arithmetic is automatic. A wrong answer shows the right one and costs you time.</p>
        <div className="speed-kinds">
          {kinds.map((k) => (
            <button key={k.id} className="speed-kind" onClick={() => begin(k.id)}>
              <b>{k.title}</b>
              <small>Target 20/20 in {clock(k.target)}</small>
              <small className={k.best != null && k.best <= k.target ? 'ok' : ''}>
                {k.best == null ? 'No perfect run yet' : `Best ${clock(k.best)}${k.best <= k.target ? ' ✓' : ''}`}
              </small>
            </button>
          ))}
        </div>
        {err && <div className="error">{err}</div>}
      </div>
    );
  }

  const elapsed = ((result ? result.seconds * 1000 : now - start) / 1000);
  const item = batch.items[idx];
  const pct = Math.round(((result ? batch.items.length : idx) / batch.items.length) * 100);
  return (
    <div className="cards daily">
      <div className="cards-head">
        <div>
          <span className="reading-kicker">Speed drill · {batch.title}</span>
          <h2>{result ? `${result.correct}/${result.count} right` : `${idx + 1} of ${batch.items.length}`}</h2>
        </div>
        <div className={`speed-clock ${elapsed > batch.target ? 'over' : ''}`} aria-label="Time">{clock(elapsed)} / {clock(batch.target)}</div>
      </div>
      <div className="daily-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${pct}%` }} /></div>

      {!result && item && (
        <div className={`practice-card ${miss !== null ? 'wrong' : ''}`}>
          <div className="speed-q"><ReactMarkdown>{item.prompt}</ReactMarkdown></div>
          <form className="pc-short" onSubmit={(e) => (e.preventDefault(), submit())}>
            <input ref={input} className="mono" aria-label="Your answer" value={text} onChange={(e) => setText(e.target.value)} readOnly={miss !== null} autoComplete="off" spellCheck={false} />
            <button className="btn" disabled={miss === null && !text.trim()}>{miss !== null ? 'Next →' : 'Enter'}</button>
          </form>
          <div className={`speed-flash ${miss !== null ? 'wrong' : ''}`}>{miss !== null && <>Not quite: it's <code>{miss}</code>. Press Enter to go on.</>}</div>
        </div>
      )}

      {result && (
        <div className="cards-done">
          <div className="cards-done-big">{result.correct === result.count && result.seconds <= result.target ? '⚡' : '✓'}</div>
          <h3>
            {result.correct}/{result.count} in {clock(result.seconds)}
            {result.newBest ? ' · new best!' : result.best != null ? ` · best ${clock(result.best)}` : ''}
          </h3>
          <p className="muted">
            {result.correct < result.count ? 'A best time needs all 20 right.' : result.seconds <= result.target ? 'Under the target: keep it there on the next runs.' : `Target is ${clock(result.target)}: go again.`}
          </p>
          {result.results.some((r) => !r.correct) && (
            <ul className="speed-misses">
              {result.results.map((r, i) => !r.correct && (
                <li key={i}><span><ReactMarkdown>{batch.items[i].prompt}</ReactMarkdown></span><code>{r.expected}</code></li>
              ))}
            </ul>
          )}
          <div className="pc-buttons" style={{ justifyContent: 'center' }}>
            <button className="btn" onClick={() => begin(batch.kind)} autoFocus>Again</button>
            <button className="btn ghost" onClick={() => setBatch(null)}>All drills</button>
          </div>
        </div>
      )}
      {err && <div className="error">{err}</div>}
    </div>
  );
}
