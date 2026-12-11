import { useCallback, useEffect, useRef, useState } from 'react';
import { api, subscribe, type SessionInfo } from './api';
import type { ChatMessage, Concept, PaneState, ServerEvent, TopoView } from './types';
import { Chat, type Activity } from './components/Chat';
import { Pane } from './components/Pane';

const emptyPane: PaneState = { activeTab: 'topology', diagrams: [] };

export default function App() {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [current, setCurrent] = useState<string | null>(() => location.hash.slice(1) || null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pane, setPane] = useState<PaneState>(emptyPane);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [streaming, setStreaming] = useState('');
  const [activity, setActivity] = useState<Activity[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState('');
  const [split, setSplit] = useState(() => Number(localStorage.getItem('labpane.split')) || 38);
  const [menu, setMenu] = useState(false);
  // Hints the learner opened on the pinned question, sent with their answer so the tutor can grade fairly.
  const [hints, setHints] = useState<{ q?: string; n: number }>({ n: 0 });
  const track = sessions.find((s) => s.id === current)?.track ?? 'ccna';

  const refreshSessions = useCallback(() => api.sessions().then(setSessions), []);

  // Pick or create a session on first load.
  useEffect(() => {
    api.sessions().then(async (list) => {
      setSessions(list);
      if (current && list.some((s) => s.id === current)) return;
      if (list.length) setCurrent(list[0].id);
      else {
        const s = await api.create('ccna');
        setSessions([s]);
        setCurrent(s.id);
      }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Load the session and follow its live events.
  useEffect(() => {
    if (!current) return;
    location.hash = current;
    let cancelled = false;
    setStreaming('');
    setActivity([]);
    setError(undefined);
    api.get(current).then((d) => {
      if (cancelled) return;
      setMessages(d.messages);
      setPane(d.pane);
      setRunning(d.running);
    });
    const onEvent = (ev: ServerEvent) => {
      switch (ev.type) {
        case 'turn_start':
          setRunning(true);
          setError(undefined);
          setStreaming('');
          setActivity([]);
          break;
        case 'text_delta':
          setStreaming((s) => s + ev.text);
          break;
        case 'tool':
          setActivity((a) => [...a, { name: ev.name, summary: ev.summary }]);
          break;
        case 'pane':
          setPane(ev.pane);
          break;
        case 'concepts':
          setConcepts(ev.concepts);
          break;
        case 'assistant_done':
          if (ev.text) setMessages((m) => [...m, { id: Date.now(), role: 'assistant', text: ev.text, createdAt: new Date().toISOString() }]);
          setStreaming('');
          break;
        case 'turn_end':
          setRunning(false);
          setActivity([]);
          if (ev.error) setError(ev.error);
          refreshSessions();
          break;
      }
    };
    const unsub = subscribe(current, onEvent);
    return () => {
      cancelled = true;
      unsub();
    };
  }, [current, refreshSessions]);

  useEffect(() => {
    api.concepts(track).then(setConcepts);
  }, [track]);

  const send = async () => {
    const text = draft.trim();
    if (!text || !current) return;
    setDraft('');
    setMessages((m) => [...m, { id: Date.now(), role: 'user', text, createdAt: new Date().toISOString() }]);
    setRunning(true);
    const hintsUsed = hints.q && hints.q === pane.question?.id ? hints.n : 0;
    try {
      await api.send(current, text, hintsUsed);
    } catch (e: any) {
      setRunning(false);
      setError(e.message);
    }
  };

  const newSession = async () => {
    const s = await api.create(track);
    await refreshSessions();
    setCurrent(s.id);
    setMenu(false);
  };

  const removeSession = async (id: string) => {
    if (!confirm('Delete this session? Your progress map is kept.')) return;
    await api.remove(id);
    const list = await api.sessions();
    setSessions(list);
    if (id === current) setCurrent(list[0]?.id ?? (await api.create('ccna')).id);
  };

  const setTab = (t: PaneState['activeTab']) => {
    setPane((p) => ({ ...p, activeTab: t }));
    if (current) api.setPane(current, { activeTab: t });
  };
  const setView = (v: TopoView) => {
    setPane((p) => ({ ...p, view: v }));
    if (current) api.setPane(current, { view: v });
  };
  const setDiagram = (id: string) => {
    setPane((p) => ({ ...p, activeDiagram: id }));
    if (current) api.setPane(current, { activeDiagram: id });
  };

  // Draggable divider between chat and pane.
  const dragging = useRef(false);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!dragging.current) return;
      const pct = Math.min(70, Math.max(22, (e.clientX / window.innerWidth) * 100));
      setSplit(pct);
    };
    const up = () => {
      if (dragging.current) localStorage.setItem('labpane.split', String(split));
      dragging.current = false;
      document.body.classList.remove('resizing');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [split]);

  const title = sessions.find((s) => s.id === current)?.title ?? 'Labpane';

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/favicon.svg" alt="" width={22} height={22} />
          <span>Labpane</span>
          <span className="track">{track.toUpperCase()}</span>
        </div>
        <div className="session-picker">
          <button className="session-current" onClick={() => setMenu(!menu)} title={title}>
            <span>{title}</span> ▾
          </button>
          {menu && (
            <div className="session-menu" onMouseLeave={() => setMenu(false)}>
              <button className="session-item new" onClick={newSession}>+ New session</button>
              {sessions.map((s) => (
                <div key={s.id} className={`session-item ${s.id === current ? 'on' : ''}`}>
                  <button onClick={() => (setCurrent(s.id), setMenu(false))}>{s.title}</button>
                  <button className="icon-btn" onClick={() => removeSession(s.id)} aria-label="Delete">×</button>
                </div>
              ))}
            </div>
          )}
        </div>
        <button className="btn small" onClick={newSession}>New session</button>
      </header>
      <main className="split" style={{ gridTemplateColumns: `${split}% 6px 1fr` }}>
        <Chat
          messages={messages}
          streaming={streaming}
          activity={activity}
          running={running}
          error={error}
          draft={draft}
          setDraft={setDraft}
          onSend={send}
          onStop={() => current && api.stop(current)}
        />
        <div
          className="divider"
          onPointerDown={() => {
            dragging.current = true;
            document.body.classList.add('resizing');
          }}
        />
        <Pane
          pane={pane}
          concepts={concepts}
          onTab={setTab}
          onDiagram={setDiagram}
          onView={setView}
          onPick={(t) => setDraft(t)}
          onHint={(q, n) => setHints({ q, n })}
        />
      </main>
    </div>
  );
}
