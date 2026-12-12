import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { buildit, type DrillCheck, type DrillDetail, type DrillMode, type DrillSummary } from '../api';
import './BuildItView.css';

const MODE_LABEL: Record<DrillMode, string> = { hints: 'With hints', recall: 'From memory', timed: 'Timed' };
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Runs one drill in its current mode: spec, terminal-like textarea, check, results and solution. */
export function DrillRunner({ drillId, onDone }: { drillId: string; onDone?: (r: { correct: boolean }) => void }) {
  const [drill, setDrill] = useState<DrillDetail | null>(null);
  const [config, setConfig] = useState('');
  const [result, setResult] = useState<DrillCheck | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [start, setStart] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  const ta = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(() => {
    setDrill(null);
    setResult(null);
    setConfig('');
    setError('');
    buildit
      .drill(drillId)
      .then((d) => {
        setDrill(d);
        setStart(Date.now());
        setNow(Date.now());
        setTimeout(() => ta.current?.focus());
      })
      .catch((e) => setError(String(e.message ?? e)));
  }, [drillId]);
  useEffect(load, [load]);

  const running = !!drill && !result;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [running]);
  const elapsed = Math.max(0, Math.round((now - start) / 1000));

  const check = async () => {
    if (!drill || result || busy) return;
    setBusy(true);
    setError('');
    try {
      const seconds = Math.min(36000, Math.round((Date.now() - start) / 1000));
      setResult(await buildit.check(drill.id, { config, seconds, mode: drill.mode }));
    } catch (e: any) {
      setError(String(e.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      check();
    } else if (e.key === 'Tab' && !e.shiftKey) {
      // Indent instead of moving focus, like a terminal sub-mode.
      e.preventDefault();
      const el = e.currentTarget;
      const { selectionStart: s, selectionEnd: end } = el;
      setConfig(config.slice(0, s) + ' ' + config.slice(end));
      requestAnimationFrame(() => el.setSelectionRange(s + 1, s + 1));
    }
  };

  if (!drill) return <div className="bi-runner">{error ? <div className="pc-error">{error}</div> : <p className="muted small">Loading drill...</p>}</div>;
  const timed = drill.mode === 'timed';
  const prompt = `${drill.device ?? 'Router'}(config)#`;
  return (
    <div className="bi-runner">
      <div className="bi-head">
        <h3>{drill.title}</h3>
        <span className="level-tag">L{drill.level}</span>
        <span className={`bi-mode ${drill.mode}`}>{MODE_LABEL[drill.mode]}</span>
        {timed && (
          <span className={`bi-clock ${elapsed > drill.target_seconds ? 'over' : ''}`} aria-live="off" title="Time against the target">
            {clock(result?.seconds ?? elapsed)} / {clock(drill.target_seconds)}
          </span>
        )}
      </div>
      <div className="bi-spec">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{drill.spec}</ReactMarkdown>
      </div>
      <div className="bi-work">
        <div className="bi-term">
          <label htmlFor={`bi-${drill.id}`} className="bi-prompt">
            {prompt}
          </label>
          <textarea
            id={`bi-${drill.id}`}
            ref={ta}
            className="bi-input"
            aria-label={`Configuration for ${drill.device ?? 'the device'}`}
            value={config}
            onChange={(e) => setConfig(e.target.value)}
            onKeyDown={onKey}
            readOnly={!!result}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            placeholder="Type the full config, one command per line"
            rows={12}
          />
        </div>
        {drill.hints.length > 0 && (
          <aside className="bi-hints" aria-label="Hints">
            <div className="muted small">Skeleton</div>
            <pre>{drill.hints.join('\n')}</pre>
          </aside>
        )}
      </div>
      {!result && (
        <div className="bi-actions">
          <button className="btn primary" onClick={check} disabled={busy || !config.trim()}>
            Check
          </button>
          <span className="muted small">Ctrl+Enter</span>
        </div>
      )}
      {error && <div className="pc-error">{error}</div>}
      {result && (
        <div className={`bi-result ${result.correct ? 'right' : 'wrong'}`}>
          <div className="verdict">{result.correct ? 'Correct' : 'Not quite'}</div>
          {result.mode === 'timed' && result.seconds != null && (
            <div className="small">
              Time {clock(result.seconds)} against a target of {clock(result.target_seconds)}
              {result.correct && (result.seconds <= result.target_seconds ? ': beaten.' : ': correct, now get it faster.')}
            </div>
          )}
          <ul className="checks">
            {result.results.map((r, i) => (
              <li key={i} className={r.ok ? 'ok' : 'bad'}>
                <span className="check-mark">{r.ok ? '✓' : '✗'}</span> {r.label}
              </li>
            ))}
            {result.forbidden.map((f, i) => (
              <li key={`f${i}`} className="bad">
                <span className="check-mark">✗</span> Should not be there: {f}
              </li>
            ))}
          </ul>
          <div>
            <div className="muted small">Solution</div>
            <pre className="bi-solution">{result.solution}</pre>
          </div>
          {result.next.mode !== drill.mode && !result.next.mastered && <div className="small muted">Next time: {MODE_LABEL[result.next.mode].toLowerCase()}.</div>}
          {result.next.mastered && <div className="small bi-mastered">Mastered.</div>}
          <div className="bi-actions">
            <button className="btn" onClick={load}>
              Try again
            </button>
            {onDone && (
              <button className="btn primary" onClick={() => onDone({ correct: result.correct })}>
                Next
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** A module's drills; pick one to run it inline. */
export function BuildItView({ module }: { module: string }) {
  const [drills, setDrills] = useState<DrillSummary[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => {
    buildit
      .list(module)
      .then((r) => setDrills(r.drills))
      .catch((e) => setError(String(e.message ?? e)));
  }, [module]);
  useEffect(refresh, [refresh]);

  if (open)
    return (
      <div className="practice">
        <button className="link-btn muted bi-back" onClick={() => (setOpen(null), refresh())}>
          ← All drills
        </button>
        <DrillRunner
          drillId={open}
          onDone={() => {
            setOpen(null);
            refresh();
          }}
        />
      </div>
    );
  if (error) return <div className="practice"><div className="pc-error">{error}</div></div>;
  if (!drills) return <div className="practice"><p className="muted small">Loading...</p></div>;
  if (!drills.length)
    return (
      <div className="empty">
        <p className="muted">No build-it drills for this module yet.</p>
      </div>
    );
  return (
    <div className="practice">
      <p className="muted small bi-intro">Type each config from memory. Each drill steps up: with hints, then from memory, then against the clock.</p>
      <ul className="bi-list">
        {drills.map((d) => (
          <li key={d.id}>
            <button className="bi-item" onClick={() => setOpen(d.id)} aria-label={`${d.title}, ${MODE_LABEL[d.mode]}${d.mastered ? ', mastered' : ''}`}>
              <span className={`bi-done ${d.mastered ? 'on' : ''}`} aria-hidden>
                {d.mastered ? '✓' : '○'}
              </span>
              <span className="bi-title">{d.title}</span>
              <span className="level-tag">L{d.level}</span>
              <span className={`bi-mode ${d.mode}`}>{MODE_LABEL[d.mode]}</span>
              <span className="bi-best muted small">{d.best != null ? `best ${clock(d.best)}` : ''}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
