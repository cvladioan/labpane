import { useEffect, useState } from 'react';
import { api, type IncidentInfo } from '../api';
import type { IncidentPane, PaneState } from '../types';
import { md } from '../md';

const LEVEL_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const ticketMd = (t: string) => md(t.replace(/([^\n])\n(?!\n)/g, '$1  \n'));
const stars = (n: number | null) => (n === null ? '' : '★'.repeat(n) + '☆'.repeat(3 - n));

/** The module's incidents: broken networks handed over as user tickets, easy to hard. */
export function IncidentsList({ sessionId, pane, onTab }: { sessionId: string; pane: PaneState; onTab: (t: PaneState['activeTab']) => void }) {
  const module = pane.practice?.module;
  const [list, setList] = useState<IncidentInfo[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const running = pane.incident;
  useEffect(() => {
    if (!module) return;
    api.incidents(module).then((r) => setList(r.incidents), (e) => setErr(String(e.message ?? e)));
  }, [module, running?.id, running?.result?.stars]);
  if (!module) return <div className="lab-empty"><p>Open a module to see its incidents.</p></div>;
  const start = async (id: string) => {
    setBusy(id);
    setErr(null);
    try {
      await api.incident(sessionId, 'start', id);
      onTab('lab');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const solved = list?.filter((i) => i.solved).length ?? 0;
  return (
    <div className="incidents">
      <div className="inc-intro">
        <h3>Incidents</h3>
        <p className="muted small">
          Something in a working network is broken. You get the ticket the users sent, a running lab and a clock. Find the fault with show commands, ping, traceroute and
          the packet walk, fix it, then press <b>Check my fix</b>. Hints cost a star.
        </p>
        {list && list.length > 0 && (
          <p className="small">
            {solved}/{list.length} solved
          </p>
        )}
      </div>
      {running && !running.result && (
        <div className="inc-running">
          <span>
            Running now: <b>{running.title}</b>
          </span>
          <button className="btn small" onClick={() => onTab('lab')}>
            Back to it →
          </button>
        </div>
      )}
      {err && <p className="lab-error">{err}</p>}
      {list === null && !err && <p className="muted">Loading…</p>}
      {list && list.length === 0 && <p className="muted">This module has no incidents yet.</p>}
      <ul className="inc-list">
        {list?.map((i) => (
          <li key={i.id} className={`inc-item ${i.solved ? 'done' : ''}`}>
            <div className="inc-row">
              <span className={`inc-level ${i.level}`}>{LEVEL_LABEL[i.level]}</span>
              <button className="inc-title linkish" aria-expanded={open === i.id} onClick={() => setOpen(open === i.id ? null : i.id)}>
                {i.title}
              </button>
              <span className="muted small">{i.minutes} min</span>
              {i.stars !== null && (
                <span className="inc-stars" title={`Best: ${i.stars} of 3 stars`}>
                  {stars(i.stars)}
                </span>
              )}
              {i.best !== null && <span className="muted small" title="Best time">⏱ {clock(i.best)}</span>}
              <button className="btn small" disabled={!!busy} onClick={() => start(i.id)}>
                {busy === i.id ? 'Building…' : i.attempts ? 'Try again' : 'Start'}
              </button>
            </div>
            {open === i.id && <div className="inc-ticket">{ticketMd(i.ticket)}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Shown above the lab consoles while an incident runs: the ticket, the clock, hints, and the post-mortem. */
export function IncidentBar({ sessionId, inc, onMap, onTab }: { sessionId: string; inc: IncidentPane; onMap: () => void; onTab: (t: PaneState['activeTab']) => void }) {
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirmGiveUp, setConfirmGiveUp] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(true);
  const done = !!inc.result;
  useEffect(() => {
    if (done) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [done]);
  const act = async (what: 'check' | 'hint' | 'giveup' | 'close' | 'start') => {
    setBusy(what);
    setErr(null);
    try {
      await api.incident(sessionId, what, what === 'start' ? inc.id : undefined);
      if (what === 'close') onTab('incidents');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      setConfirmGiveUp(false);
    }
  };
  const walk = async () => {
    const w = inc.result?.walk;
    if (!w) return;
    setBusy('walk');
    setErr(null);
    try {
      await api.labWalk(sessionId, { from: w.from, to: w.to, kind: w.kind ?? 'ping', port: w.port, clear: true });
      onMap();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const elapsed = (now - inc.startedAt) / 1000;
  const over = elapsed > inc.minutes * 60;
  const last = inc.lastCheck;
  const passed = last?.checks.filter((c) => c.ok).length ?? 0;
  const r = inc.result;
  return (
    <section className="inc-bar" aria-label="Incident">
      <div className="inc-head">
        <span className={`inc-level ${inc.level}`}>{LEVEL_LABEL[inc.level]}</span>
        <b className="inc-head-title">{inc.title}</b>
        {!r && (
          <span className={`inc-clock ${over ? 'over' : ''}`} title={`Target: ${inc.minutes} minutes`} aria-live="off">
            ⏱ {clock(elapsed)} / {inc.minutes}:00
          </span>
        )}
        <div className="inc-actions">
          {!r && (
            <>
              <button className="btn small" disabled={!!busy} onClick={() => act('check')}>
                {busy === 'check' ? 'Checking…' : 'Check my fix'}
              </button>
              <button className="btn small ghost" disabled={!!busy || inc.hints.length >= inc.hintsTotal} onClick={() => act('hint')}>
                Hint ({inc.hintsTotal - inc.hints.length} left)
              </button>
              {confirmGiveUp ? (
                <span className="inc-confirm">
                  Show the answer?{' '}
                  <button className="btn small ghost inc-danger" onClick={() => act('giveup')}>
                    Yes, give up
                  </button>
                  <button className="btn small ghost" onClick={() => setConfirmGiveUp(false)}>
                    Keep going
                  </button>
                </span>
              ) : (
                <button className="btn small ghost" disabled={!!busy} onClick={() => setConfirmGiveUp(true)}>
                  Give up
                </button>
              )}
            </>
          )}
          <button className="btn small ghost" disabled={!!busy} onClick={() => act('close')} title="Back to this module's incidents">
            All incidents
          </button>
        </div>
      </div>
      {!r && (
        <details className="inc-ticket" open={ticketOpen} onToggle={(e) => setTicketOpen((e.target as HTMLDetailsElement).open)}>
          <summary>Ticket</summary>
          {ticketMd(inc.ticket)}
        </details>
      )}
      {inc.hints.length > 0 && !r && (
        <ol className="inc-hints">
          {inc.hints.map((h, i) => (
            <li key={i}>{md(h)}</li>
          ))}
        </ol>
      )}
      {!r && last && (
        <p className="inc-check small" role="status">
          Last check: {passed} of {last.checks.length} checks pass. Not fixed yet, keep digging.
        </p>
      )}
      {err && <p className="lab-error">{err}</p>}
      {r && (
        <div className={`inc-result ${r.solved ? 'ok' : 'gave-up'}`}>
          <div className="inc-result-head">
            <span className="inc-stars big">{stars(r.stars)}</span>
            <b>{r.solved ? `Fixed in ${clock(r.seconds)}` : 'Gave up'}</b>
            <span className="muted small">
              {r.solved ? (r.seconds <= inc.minutes * 60 ? `inside the ${inc.minutes} minute target` : `target was ${inc.minutes} minutes`) : ''}
              {inc.hints.length > 0 ? ` · ${inc.hints.length} hint${inc.hints.length > 1 ? 's' : ''}` : ''}
            </span>
          </div>
          {last && (
            <ul className="inc-checks">
              {last.checks.map((c, i) => (
                <li key={i} className={c.ok ? 'ok' : 'no'}>
                  {c.ok ? '✓' : '✗'} {c.label}
                </li>
              ))}
            </ul>
          )}
          <h4>What was wrong</h4>
          {md(r.cause)}
          <h4>How a senior engineer finds it</h4>
          {md(r.find)}
          <h4>The fix</h4>
          <div className="inc-fix">
            {Object.entries(r.solution).map(([dev, lines]) => (
              <div key={dev}>
                <div className="muted small">{dev}</div>
                <pre>{lines.join('\n')}</pre>
              </div>
            ))}
          </div>
          <div className="inc-result-actions">
            {r.walk && (
              <button className="btn small" disabled={!!busy} onClick={walk} title="Send the packet from the ticket and follow it on the map">
                {busy === 'walk' ? 'Walking…' : `Walk the packet (${r.walk.from} → ${r.walk.to})`}
              </button>
            )}
            <button className="btn small ghost" disabled={!!busy} onClick={() => act('start')}>
              {busy === 'start' ? 'Rebuilding…' : 'Try it again'}
            </button>
            <button className="btn small ghost" disabled={!!busy} onClick={() => act('close')}>
              Next incident
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
