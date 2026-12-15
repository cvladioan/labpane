import { getTrack } from '../tracks';
import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { loadDisplay } from '../display';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { api, type LabInfo, type LabTask } from '../api';
import type { PaneState } from '../types';
import { LabTaskStrip } from './PracticeView';
import { WlcGui } from './WlcGui';
import { DevFiles } from './DevFiles';
import { WalkForm } from './WalkForm';
import { IncidentBar } from './IncidentsView';

/** One live terminal bound to a lab node's shell over a websocket. Stays mounted while hidden. */
function NodeTerminal({ lab, node, visible, epoch }: { lab: string; node: string; visible: boolean; epoch: number }) {
  const el = useRef<HTMLDivElement>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const [state, setState] = useState<'connecting' | 'open' | 'closed'>('connecting');
  const [gen, setGen] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const term = new Terminal({
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: 13,
      cursorBlink: true,
      theme: { background: '#0b1020', foreground: '#d6deeb' },
      scrollback: 5000,
      screenReaderMode: loadDisplay().reader,
    });
    const onDisplay = () => (term.options.screenReaderMode = loadDisplay().reader);
    window.addEventListener('labpane:display', onDisplay);
    termRef.current = term;
    const fit = new FitAddon();
    fitRef.current = fit;
    term.loadAddon(fit);
    term.open(el.current!);
    try {
      fit.fit();
    } catch {}
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(
      `${proto}://${location.host}/api/labs/${encodeURIComponent(lab)}/nodes/${encodeURIComponent(node)}/shell?cols=${term.cols}&rows=${term.rows}`,
    );
    ws.binaryType = 'arraybuffer';
    setState('connecting');
    ws.onopen = () => {
      setState('open');
      // Type straight away: the console in front takes the keyboard (not on touch screens, where it would pop the keyboard up).
      if (visibleRef.current && !matchMedia('(pointer: coarse)').matches) term.focus();
    };
    ws.onmessage = (m) => {
      if (typeof m.data === 'string') {
        try {
          const msg = JSON.parse(m.data);
          if (msg.exit) term.write(`\r\n\x1b[90m[session ended${msg.exit.error ? `: ${msg.exit.error}` : ''}]\x1b[0m\r\n`);
        } catch {}
        return;
      }
      term.write(new Uint8Array(m.data));
    };
    ws.onclose = () => setState('closed');
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return true;
      if (e.code === 'KeyC' && term.hasSelection()) {
        navigator.clipboard?.writeText(term.getSelection()).catch(() => {});
        return false;
      }
      if (e.code === 'KeyV') {
        navigator.clipboard?.readText().then((t) => t && term.paste(t), () => {});
        return false;
      }
      return true;
    });
    const sub = term.onData((d) => ws.readyState === ws.OPEN && ws.send(new TextEncoder().encode(d)));
    // Copy on select (as in PuTTY): select a token or an id with the mouse and it is on the clipboard. Right-click pastes.
    let copyTimer = 0;
    const sel = term.onSelectionChange(() => {
      const t = term.getSelection();
      if (!t.trim() || !navigator.clipboard || !loadDisplay().copySelect) return;
      navigator.clipboard.writeText(t).then(() => {
        setCopied(true);
        clearTimeout(copyTimer);
        copyTimer = window.setTimeout(() => setCopied(false), 1500);
      }, () => {});
    });
    const onContext = (e: MouseEvent) => {
      if (!navigator.clipboard?.readText || !loadDisplay().copySelect) return;
      e.preventDefault();
      navigator.clipboard.readText().then((t) => t && term.paste(t), () => {});
    };
    el.current!.addEventListener('contextmenu', onContext);
    const resize = term.onResize(({ cols, rows }) => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ resize: [cols, rows] })));
    const ro = new ResizeObserver(() => {
      try {
        fit.fit();
      } catch {}
    });
    ro.observe(el.current!);
    return () => {
      window.removeEventListener('labpane:display', onDisplay);
      ro.disconnect();
      sub.dispose();
      sel.dispose();
      clearTimeout(copyTimer);
      el.current?.removeEventListener('contextmenu', onContext);
      resize.dispose();
      ws.close();
      term.dispose();
    };
  }, [lab, node, gen, epoch]);

  useEffect(() => {
    if (visible)
      requestAnimationFrame(() => {
        try {
          fitRef.current?.fit();
        } catch {}
        if (!matchMedia('(pointer: coarse)').matches) termRef.current?.focus();
      });
  }, [visible]);

  return (
    <div className="term-wrap" style={{ display: visible ? 'flex' : 'none' }} role="group" aria-label={`${node} console`}>
      <div className="term" ref={el} />
      {copied && (
        <div className="term-copied" role="status">
          Copied. Right-click to paste.
        </div>
      )}
      {state === 'closed' && (
        <button className="term-reconnect" onClick={() => setGen((g) => g + 1)}>
          Reconnect
        </button>
      )}
    </div>
  );
}

export function LabView({ sessionId, pane, onNode, onMap, onTab }: { sessionId: string; pane: PaneState; onNode: (n: string) => void; onMap: () => void; onTab: (t: PaneState['activeTab']) => void }) {
  const [labs, setLabs] = useState<LabInfo[] | null>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0); // bump to reconnect every terminal after a redeploy
  const [tasks, setTasks] = useState<LabTask[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [picker, setPicker] = useState(false); // the task list while a lab runs
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [gui, setGui] = useState(false); // WLC: web GUI instead of the CLI console
  const [walking, setWalking] = useState(false); // the packet walk form
  // Each task opens in the view it needs: the WLC GUI for GUI tasks, the file editor when a file is to be written.
  const taskId = pane.practice?.item?.id;
  const taskPrompt = pane.practice?.item?.prompt ?? '';
  useEffect(() => {
    setGui(/\bGUI\b|web interface|switch to \W*Files/i.test(taskPrompt) || /\b(write|create|edit)\b[^.]*\.(py|ya?ml|ini|cfg)\b/i.test(taskPrompt));
  }, [taskId]);
  const module = pane.practice?.module;
  const lastResult = pane.practice?.result?.correct;
  useEffect(() => {
    if (!module) return setTasks(null);
    api.practiceLabs(sessionId).then((r) => setTasks(r.tasks), () => setTasks(null));
  }, [sessionId, module, lastResult]);
  /** Make a task the current item and open its lab (reusing it if it already runs). */
  const startTask = (t: LabTask) =>
    run('task', async () => {
      setPicker(false);
      await api.practicePick(sessionId, t.id, 'lab');
      if (t.lab && !(pane.lab?.id === t.lab && pane.lab.deployedAt)) await api.labDeploy(sessionId, t.lab);
      if (t.task) await api.practiceSetupTask(sessionId, t.id);
    });

  const refresh = () =>
    api
      .labs()
      .then((r) => {
        setAvailable(r.available);
        setLabs(r.labs.filter((l) => !l.meta.track || l.meta.track === getTrack() || l.id === pane.lab?.id));
        if (r.error) setError(r.error);
      })
      .catch((e) => setError(String(e.message ?? e)));

  // Re-read lab state and reconnect terminals whenever a deploy/stop happens (here, by the tutor, or in another tab).
  useEffect(() => {
    refresh();
    setEpoch((e) => e + 1);
  }, [pane.lab?.id, pane.lab?.deployedAt]);

  const run = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e: any) {
      setError(String(e.message ?? e));
    } finally {
      setBusy(null);
      refresh();
    }
  };

  if (available === null) return <div className="lab-empty"><p>Checking labs…</p></div>;
  if (!available) {
    return (
      <div className="lab-empty">
        <h3>Real labs are not set up on this server yet</h3>
        <p>
          On the server run <code>sudo ~/labpane/helper/install.sh</code>, then <code>docker compose up -d</code> in <code>~/labpane</code>.
        </p>
        {error && <p className="lab-error">{error}</p>}
      </div>
    );
  }

  const current = pane.lab ? labs?.find((l) => l.id === pane.lab!.id) : undefined;
  const isCluster = (current?.meta as { engine?: string } | undefined)?.engine === 'kind';
  const running = current && Object.values(current.nodes).some((s) => s === 'running');

  const titleOf = (id?: string) => labs?.find((l) => l.id === id)?.meta.title ?? (id === 'cka-cluster' ? 'Real Kubernetes cluster (kind, 1 control plane + 1 worker, on your server)' : id ? `Real lab: ${id} (FRR routers on your server)` : '');
  const canRun = (id?: string) => !!labs?.some((l) => l.id === id);
  const labCard = (l: LabInfo) => (
    <div key={l.id} className="lab-card">
      <div className="lab-card-title">
        {l.meta.title} <span className="lab-kind">{l.meta.sim ? 'Simulator' : 'Real (FRR)'}</span>
      </div>
      <div className="lab-card-desc">{l.meta.description}</div>
      <button disabled={!!busy} onClick={() => run('deploy', () => api.labDeploy(sessionId, l.id))}>
        {busy === 'deploy' ? (l.meta.sim ? 'Starting…' : 'Starting… (up to a minute)') : Object.keys(l.nodes).length ? 'Open (running)' : 'Free play'}
      </button>
    </div>
  );

  if (!pane.lab || !current || picker) {
    const groups = groupByLab(tasks ?? []);
    const doneN = (tasks ?? []).filter((t) => t.done).length;
    return (
      <div className="lab-empty lab-picker">
        {tasks && tasks.length > 0 ? (
          <>
            <div className="lab-head">
              <h3>Labs for this module</h3>
              {picker && current && (
                <button className="btn small ghost" onClick={() => setPicker(false)}>
                  Back to {current.meta.title.split(':')[0]} →
                </button>
              )}
            </div>
            <p className="muted small">
              {doneN}/{tasks.length} tasks done. Each task opens its lab with the task beside the console, and <b>Check my work</b> grades it. Simulator labs start instantly.
            </p>
            {groups.map(([lab, ts]) => (
              <div key={lab} className="lab-group">
                <div className="lab-group-title">{titleOf(lab)}</div>
                {!canRun(lab) && labs && <p className="muted small">This lab needs the real-lab helper on the server, which is not set up here.</p>}
                <ul className="lab-tasks">
                  {(openGroups[lab] ? ts : ts.filter((t) => !t.done).slice(0, 6)).map((t) => (
                    <li key={t.id} className={t.done ? 'done' : ''}>
                      <span className="check-mark">{t.done ? '✓' : t.tried ? '◐' : '○'}</span>
                      <span className="lt-text">{firstLine(t.prompt)}</span>
                      {t.level && <span className="level-tag">L{t.level}</span>}
                      <button className="btn small" disabled={!!busy || !canRun(t.lab)} onClick={() => startTask(t)}>
                        {busy === 'task' ? 'Opening…' : t.done ? 'Again' : 'Start'}
                      </button>
                    </li>
                  ))}
                </ul>
                {!openGroups[lab] && ts.length > ts.filter((t) => !t.done).slice(0, 6).length && (
                  <button className="link-btn" onClick={() => setOpenGroups({ ...openGroups, [lab]: true })}>
                    Show all {ts.length} tasks{ts.some((t) => t.done) ? ` (${ts.filter((t) => t.done).length} done)` : ''}
                  </button>
                )}
              </div>
            ))}
          </>
        ) : (
          <>
            {module ? (
              <>
                <h3>No hands-on lab in this module</h3>
                <p className="muted">This topic is tested with questions on the CCNA, so it has no lab tasks. The labs below are open for free play.</p>
              </>
            ) : (
              <>
                <h3>Pick a lab</h3>
                <p>Simulator labs run Cisco-style switches and routers inside Labpane and start instantly. Real labs run FRR routers on your server. Ask the tutor for one, or start it here.</p>
              </>
            )}
          </>
        )}
        {labs === null && <p>Loading…</p>}
        {tasks && tasks.length > 0 ? (
          <details className="all-labs" open={showAll} onToggle={(e) => setShowAll((e.target as HTMLDetailsElement).open)}>
            <summary>All labs ({labs?.length ?? 0}) for free play</summary>
            {showAll && <div className="lab-list">{labs?.map(labCard)}</div>}
          </details>
        ) : (
          <div className="lab-list">{labs?.map(labCard)}</div>
        )}
        {error && <p className="lab-error">{error}</p>}
      </div>
    );
  }

  // After a task passes: the next undone task, in this lab first.
  const curId = pane.practice?.item?.id;
  const undone = (tasks ?? []).filter((t) => !t.done && t.id !== curId && canRun(t.lab));
  const nextTask = undone.find((t) => t.lab === current.id) ?? undone[0];
  const nodes = Object.keys(current.meta.nodes);
  const active = pane.lab.node && nodes.includes(pane.lab.node) ? pane.lab.node : nodes[0];
  const isWlc = current.meta.nodes[active]?.label === 'wireless controller';
  const isDev = current.meta.nodes[active]?.label === 'automation host';
  const alt = (isWlc || isDev) && gui;
  const incident = pane.incident && pane.incident.lab === current.id ? pane.incident : undefined; // the GUI or the file editor instead of the console
  return (
    <div className="lab">
      <div className="lab-head">
        <div className="lab-title">
          <span className={`dot ${running ? 'up' : 'down'}`} />
          {current.meta.title}
        </div>
        <div className="lab-actions">
          {(tasks ?? []).length > 0 && (
            <button className="ghost" onClick={() => setPicker(true)} title="This module's lab tasks">
              Tasks
            </button>
          )}
          {running && current.meta.sim && (
            <button className={`ghost ${walking ? 'on' : ''}`} aria-expanded={walking} onClick={() => setWalking(!walking)} title="Send one packet and follow every step on the map">
              Walk a packet
            </button>
          )}
          <button className="ghost" onClick={onMap}>
            Map
          </button>
          <button
            className="ghost"
            disabled={!!busy}
            onClick={() => {
              if (running && !confirm(isCluster ? 'Rebuild the cluster from scratch? It takes a few minutes and erases everything on it.' : 'Reset the lab? This erases all configuration on every device.')) return;
              run('deploy', () => api.labDeploy(sessionId, current.id, running));
            }}
          >
            {busy === 'deploy' ? (isCluster ? 'Building the cluster (a few minutes)…' : 'Starting…') : running ? (isCluster ? 'Rebuild cluster' : 'Reset lab') : isCluster ? 'Start cluster' : 'Start lab'}
          </button>
          {running && (
            <button className="ghost" disabled={!!busy} onClick={() => run('destroy', () => api.labDestroy(sessionId))}>
              {busy === 'destroy' ? 'Stopping…' : 'Stop'}
            </button>
          )}
        </div>
      </div>
      {walking && running && current.meta.sim && (
        <WalkForm
          sessionId={sessionId}
          lab={current}
          start={active}
          onClose={() => setWalking(false)}
          onDone={() => {
            setWalking(false);
            onMap();
          }}
        />
      )}
      {incident && <IncidentBar sessionId={sessionId} inc={incident} onMap={onMap} onTab={onTab} />}
      {!incident && pane.lab.task && !(pane.practice?.item?.type === 'lab' && pane.practice.item.lab === pane.lab.id) && <div className="lab-task">Task: {pane.lab.task}</div>}
      {!incident && <LabTaskStrip sessionId={sessionId} pane={pane} onTab={onTab} onNextTask={nextTask ? () => startTask(nextTask) : undefined} />}
      {!incident && !(pane.practice?.item?.type === 'lab' && pane.practice.item.lab === current.id) && (tasks ?? []).some((t) => t.lab === current.id) && (
        <details className="lab-practice lab-pick" open>
          <summary>Tasks in this lab ({(tasks ?? []).filter((t) => t.lab === current.id && t.done).length}/{(tasks ?? []).filter((t) => t.lab === current.id).length} done)</summary>
          <ul className="lab-tasks">
            {(tasks ?? [])
              .filter((t) => t.lab === current.id)
              .map((t) => (
                <li key={t.id} className={t.done ? 'done' : ''}>
                  <span className="check-mark">{t.done ? '✓' : t.tried ? '◐' : '○'}</span>
                  <span className="lt-text">{firstLine(t.prompt)}</span>
                  <button className="btn small" disabled={!!busy} onClick={() => run('task', () => api.practicePick(sessionId, t.id, 'lab'))}>
                    Do this task
                  </button>
                </li>
              ))}
          </ul>
        </details>
      )}
      {error && <div className="lab-error">{error}</div>}
      <div className="lab-nodes">
        {nodes.map((n) => (
          <button key={n} className={`lab-node ${n === active ? 'on' : ''}`} onClick={() => onNode(n)}>
            <span className={`dot ${current.nodes[n] === 'running' ? 'up' : 'down'}`} />
            {n}
            <span className="lab-node-kind">{current.meta.nodes[n].label ?? current.meta.nodes[n].kind}</span>
          </button>
        ))}
        {(isWlc || isDev) && running && (
          <div className="wlc-switch" role="group" aria-label={`${active} view`}>
            <button className={gui ? 'on' : ''} aria-pressed={gui} onClick={() => setGui(true)}>
              {isWlc ? 'Web GUI' : 'Files'}
            </button>
            <button className={!gui ? 'on' : ''} aria-pressed={!gui} onClick={() => setGui(false)}>
              {isWlc ? 'CLI' : 'Console'}
            </button>
          </div>
        )}
      </div>
      {running ? (
        <>
          {isWlc && gui && <WlcGui lab={current.id} node={active} />}
          {isDev && gui && <DevFiles key={`${current.id}:${active}:${epoch}`} lab={current.id} node={active} />}
          {nodes.map((n) => (
            <NodeTerminal key={n} lab={current.id} node={n} visible={n === active && !alt} epoch={epoch} />
          ))}
        </>
      ) : (
        <div className="lab-empty">
          <p>The lab is stopped. Start it to get terminals.</p>
        </div>
      )}
      {current.meta.cli && <div className="lab-cli">{current.meta.cli}</div>}
    </div>
  );
}

/** First sentence-ish line of a task prompt, without markdown marks, for lists. */
function firstLine(p: string) {
  const line = p.split('\n').find((l) => l.trim()) ?? '';
  const plain = line.replace(/[*_`#>]/g, '').trim();
  return plain.length > 140 ? plain.slice(0, 137) + '…' : plain;
}

function groupByLab(tasks: LabTask[]): [string, LabTask[]][] {
  const m = new Map<string, LabTask[]>();
  for (const t of tasks) {
    const k = t.lab ?? '';
    m.set(k, [...(m.get(k) ?? []), t]);
  }
  return [...m];
}
