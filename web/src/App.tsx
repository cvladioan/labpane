import { TutorSettingsButton } from './components/TutorSettings';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, subscribe, type CourseChapter, type CourseModule, type SessionInfo } from './api';
import type { ChatMessage, Concept, PaneState, ServerEvent, TopoView } from './types';
import { Chat, type Activity } from './components/Chat';
import { Pane } from './components/Pane';
import { CourseNav } from './components/CourseNav';
import { ExamView } from './components/ExamView';
import { FlashcardView } from './components/FlashcardView';
import { DailyView } from './components/DailyView';
import { SpeedDrillView } from './components/SpeedDrillView';
import { dailyApi } from './api';

function useIsPhone() {
  const [phone, setPhone] = useState(() => window.matchMedia('(max-width: 900px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

const emptyPane: PaneState = { activeTab: 'topology', diagrams: [] };

export default function App() {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [current, setCurrent] = useState<string | null>(() => (['#exam', '#cards', '#daily', '#speed'].includes(location.hash) ? null : location.hash.slice(1) || null));
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pane, setPane] = useState<PaneState>(emptyPane);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [due, setDue] = useState(0);
  const [streaming, setStreaming] = useState('');
  const [activity, setActivity] = useState<Activity[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState('');
  const echo = useRef<string[]>([]); // texts this tab sent, so their server echo isn't shown twice
  const [hintsUsed, setHintsUsed] = useState<{ q: string; n: number } | null>(null);
  const [split, setSplit] = useState(() => Number(localStorage.getItem('labpane.split')) || 38);
  const [menu, setMenu] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const down = (e: PointerEvent) => !pickerRef.current?.contains(e.target as Node) && setMenu(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [menu]);
  const [chapters, setChapters] = useState<CourseChapter[]>([]);
  // Tutor column: auto (open once there is a conversation, or in free chat) unless the learner toggled it.
  const [chatPref, setChatPref] = useState<boolean | null>(null);
  const [examMode, setExamMode] = useState(() => location.hash === '#exam' || !!localStorage.getItem('labpane.exam'));
  const [cardsMode, setCardsMode] = useState(() => location.hash === '#cards' && !localStorage.getItem('labpane.exam'));
  const [cardsModule, setCardsModule] = useState<string | null>(null);
  const [cardsDue, setCardsDue] = useState(0);
  const refreshCards = useCallback(() => {
    api.flashStats().then((st) => setCardsDue(st.due + st.newLeftToday)).catch(() => {});
  }, []);
  useEffect(refreshCards, [refreshCards]);
  const [dailyMode, setDailyMode] = useState(() => location.hash === '#daily' && !localStorage.getItem('labpane.exam'));
  const [dailyDue, setDailyDue] = useState(0);
  const [speedMode, setSpeedMode] = useState(() => location.hash === '#speed' && !localStorage.getItem('labpane.exam'));
  const refreshDaily = useCallback(() => {
    dailyApi.count().then((r) => setDailyDue(r.due)).catch(() => {});
  }, []);
  useEffect(refreshDaily, [refreshDaily]);
  // The Read tab's "Learn the flashcards" button.
  useEffect(() => {
    const on = (e: Event) => {
      setExamMode(false);
      setDailyMode(false);
      setSpeedMode(false);
      setCardsModule((e as CustomEvent<string | null>).detail ?? null);
      setCardsMode(true);
    };
    window.addEventListener('labpane:cards', on);
    return () => window.removeEventListener('labpane:cards', on);
  }, []);
  // Desktop: remember open/closed. Phone: the menu overlays the app, so it starts closed.
  const [navOpen, setNavOpen] = useState(() => window.innerWidth > 900 && localStorage.getItem('labpane.nav') !== '0');
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const onChange = () => mq.matches && setNavOpen(false);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const currentSession = sessions.find((s) => s.id === current);
  const track = currentSession?.track ?? 'ccna';
  const currentModule = currentSession?.module;

  const refreshCourse = useCallback(() => api.course(track).then((c) => setChapters(c.chapters)).catch(() => {}), [track]);
  useEffect(() => {
    refreshCourse();
  }, [refreshCourse, pane.practice?.stats?.attempts, pane.practice?.stats?.done]);
  const toggleNav = (v = !navOpen) => {
    setNavOpen(v);
    if (window.innerWidth > 900) localStorage.setItem('labpane.nav', v ? '1' : '0');
  };

  const refreshSessions = useCallback(() => api.sessions().then(setSessions), []);
  const refreshDue = useCallback(() => api.review(track).then((d) => setDue(d.length)), [track]);

  // Pick or create a session on first load.
  useEffect(() => {
    api.sessions().then(async (list) => {
      setSessions(list);
      if (current && list.some((s) => s.id === current)) return;
      if (list.length) setCurrent(list[0].id);
      else {
        // First visit: open the first module of the course.
        const c = await api.course('ccna').catch(() => null);
        const first = c?.chapters[0]?.modules[0];
        const s = first ? await api.createModule('ccna', first.id) : await api.create('ccna');
        setSessions([s]);
        setCurrent(s.id);
      }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Load the session and follow its live events.
  useEffect(() => {
    if (!current) return;
    setChatPref(null);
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
        case 'user_message':
          // Our own sends are already shown; this is for other tabs/devices on the same session.
          if (echo.current.length && echo.current[0] === ev.text) echo.current.shift();
          else setMessages((m) => [...m, { id: Date.now(), role: 'user', text: ev.text, createdAt: new Date().toISOString() }]);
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
          refreshDue();
          break;
        case 'classmate':
          setMessages((m) => [...m, { id: Date.now() + Math.random(), role: 'classmate', text: ev.text, createdAt: new Date().toISOString(), meta: { kind: ev.kind } as any }]);
          break;
        case 'assistant_done':
          if (ev.text) setMessages((m) => [...m, { id: Date.now(), role: 'assistant', text: ev.text, createdAt: new Date().toISOString(), meta: ev.meta }]);
          setStreaming('');
          break;
        case 'turn_end':
          setRunning(false);
          setActivity([]);
          if (ev.error) setError(ev.error);
          refreshSessions();
          refreshDue();
          break;
      }
    };
    const unsub = subscribe(current, onEvent);
    return () => {
      cancelled = true;
      unsub();
    };
  }, [current, refreshSessions, refreshDue]);

  useEffect(() => {
    api.concepts(track).then(setConcepts);
    refreshDue();
    const t = setInterval(refreshDue, 5 * 60_000);
    return () => clearInterval(t);
  }, [track, refreshDue]);

  const sendText = async (raw: string, isAnswer = false) => {
    setChatPref((p) => (p === false ? null : p));
    let text = raw.trim();
    if (!text || !current) return;
    // Tell the tutor how much help this answer needed (only for answers typed in the composer).
    if (isAnswer && hintsUsed && hintsUsed.q === pane.question?.id && hintsUsed.n > 0) {
      text += `\n\n(I opened ${hintsUsed.n} hint${hintsUsed.n > 1 ? 's' : ''}.)`;
      setHintsUsed(null);
    }
    setMessages((m) => [...m, { id: Date.now(), role: 'user', text, createdAt: new Date().toISOString() }]);
    echo.current.push(text);
    setRunning(true);
    try {
      await api.send(current, text);
    } catch (e: any) {
      echo.current = echo.current.filter((t) => t !== text);
      setRunning(false);
      setError(e.message);
    }
  };
  const send = () => {
    const text = draft;
    setDraft('');
    return sendText(text, true);
  };

  const newSession = async () => {
    const s = await api.create(track);
    await refreshSessions();
    setCurrent(s.id);
    setMenu(false);
  };

  const openModule = async (m: CourseModule) => {
    setExamMode(false);
    setCardsMode(false);
    setDailyMode(false);
      setSpeedMode(false);
    if (window.innerWidth <= 900) toggleNav(false);
    if (m.session && sessions.some((s) => s.id === m.session)) return setCurrent(m.session);
    const s = await api.createModule(track, m.id);
    await refreshSessions();
    refreshCourse();
    setCurrent(s.id);
  };
  const openFree = async () => {
    setExamMode(false);
    setCardsMode(false);
    setDailyMode(false);
      setSpeedMode(false);
    if (window.innerWidth <= 900) toggleNav(false);
    const free = sessions.find((s) => !s.module);
    if (free) return setCurrent(free.id);
    await newSession();
  };

  const removeSession = async (id: string) => {
    if (!confirm('Delete this session? Your progress map is kept.')) return;
    await api.remove(id);
    const list = await api.sessions();
    setSessions(list);
    if (id === current) setCurrent(list[0]?.id ?? (await api.create('ccna')).id);
    refreshCourse();
  };

  const setTab = (t: PaneState['activeTab']) => {
    setPane((p) => ({ ...p, activeTab: t }));
    if (current) api.setPane(current, { activeTab: t });
  };
  const setDiagram = (id: string) => {
    setPane((p) => ({ ...p, activeDiagram: id }));
    if (current) api.setPane(current, { activeDiagram: id });
  };
  const setHop = useCallback(
    (hop: number, jump?: boolean) => {
      setPane((p) => ({ ...p, hop, ...(jump ? { activeTab: 'topology' as const } : {}) }));
      if (current) api.setPane(current, { hop, ...(jump ? { activeTab: 'topology' as const } : {}) });
    },
    [current],
  );
  const setLabNode = (node: string) => {
    setPane((p) => (p.lab ? { ...p, lab: { ...p.lab, node } } : p));
    if (current) api.setPane(current, { labNode: node });
  };
  const setView = (view: TopoView) => {
    setPane((p) => ({ ...p, view }));
    if (current) api.setPane(current, { view });
  };
  const predict = async (hop: number, guesses: Record<string, string>, reasoning: string) => {
    if (!current) return;
    try {
      await api.predict(current, hop, guesses, reasoning);
      const r = await api.get(current);
      setMessages(r.messages);
    } catch (e: any) {
      setError(e.message);
    }
  };

  // Draggable divider between chat and pane.
  const dragging = useRef(false);
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!dragging.current) return;
      const r = mainRef.current?.getBoundingClientRect() ?? { left: 0, width: window.innerWidth };
      const pct = Math.min(70, Math.max(22, ((e.clientX - r.left) / r.width) * 100));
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

  const phone = useIsPhone();
  const chatOpen = chatPref ?? ((messages.length > 0 || !!streaming || running || !currentModule) && !(phone && pane.activeTab === 'lab'));
  const title = examMode ? 'Mock exam' : speedMode ? 'Speed drills' : dailyMode ? "Today's practice" : cardsMode ? 'Flashcards' : sessions.find((s) => s.id === current)?.title ?? 'Labpane';
  const mod = currentModule ? chapters.flatMap((c) => c.modules).find((m) => m.id === currentModule) : undefined;
  const moduleWelcome = mod && {
    title: mod.title,
    text: 'Start with the short lesson on the Read tab, then work through the Practice tab. Bring the tutor in whenever you want something explained. In this module you will:',
    objectives: mod.objectives,
    starters: [
      'Teach me this module from the reading, one idea at a time with an example on the map. Explain first, then ask me one easy question about what you just showed.',
      'Quiz me on what I keep getting wrong in this module, one question at a time.',
      'Give me a hands-on task for this module and check my work.',
    ],
  };

  return (
    <div className="app">
      <header className="topbar">
        <button className={`icon-btn nav-toggle ${navOpen ? 'on' : ''}`} onClick={() => toggleNav()} aria-label="Course menu" title="Course menu">
          ☰
        </button>
        <div className="brand">
          <img src="/favicon.svg" alt="" width={22} height={22} />
          <span>Labpane</span>
          <span className="track">{track.toUpperCase()}</span>
        </div>
        <div className="session-picker" ref={pickerRef}>
          <button className="session-current" onClick={() => setMenu(!menu)} title={title}>
            <span>{title}</span> ▾
          </button>
          {menu && (
            <div className="session-menu">
              <button className="session-item new" onClick={newSession}>+ New free session</button>
              {sessions.map((s) => (
                <div key={s.id} className={`session-item ${s.id === current ? 'on' : ''}`}>
                  <button onClick={() => (setCurrent(s.id), setMenu(false))}>
                    {s.module && <span className="session-kind">module</span>}
                    {s.title}
                  </button>
                  <button className="icon-btn" onClick={() => removeSession(s.id)} aria-label="Delete">×</button>
                </div>
              ))}
            </div>
          )}
        </div>
        {due > 0 && (
          <button className="btn small review-btn" disabled={running} onClick={() => sendText('Start my spaced review: quiz me on what is due, mixed together.')}>
            Review · {due} due
          </button>
        )}
        <TutorSettingsButton />
        <button className="btn small ghost" onClick={() => api.logout()} title="Sign out">Sign out</button>
      </header>
      <div className={`body ${navOpen ? 'nav-open' : ''}`}>
      {navOpen && (
        <CourseNav
          chapters={chapters}
          currentModule={examMode || cardsMode || dailyMode || speedMode ? null : currentModule}
          open={navOpen}
          onClose={() => toggleNav(false)}
          onOpen={openModule}
          onFree={openFree}
          freeActive={!examMode && !cardsMode && !dailyMode && !speedMode && !!currentSession && !currentModule}
          onExam={() => {
            if (window.innerWidth <= 900) toggleNav(false);
            setCardsMode(false);
            setDailyMode(false);
      setSpeedMode(false);
            setExamMode(true);
          }}
          examActive={examMode}
          onCards={() => {
            if (window.innerWidth <= 900) toggleNav(false);
            setExamMode(false);
            setDailyMode(false);
      setSpeedMode(false);
            setCardsModule(null);
            setCardsMode(true);
          }}
          cardsActive={cardsMode}
          cardsDue={cardsDue}
          onDaily={() => {
            if (window.innerWidth <= 900) toggleNav(false);
            setExamMode(false);
            setCardsMode(false);
            setDailyMode(true);
            setSpeedMode(false);
            refreshDaily();
          }}
          dailyActive={dailyMode && !speedMode && !examMode}
          onSpeed={() => {
            if (window.innerWidth <= 900) toggleNav(false);
            setExamMode(false);
            setCardsMode(false);
            setDailyMode(false);
            setSpeedMode(true);
          }}
          speedActive={speedMode && !examMode}
          dailyDue={dailyDue}
        />
      )}
      {speedMode && !examMode ? (
        <main className="exam-main">
          <SpeedDrillView />
        </main>
      ) : dailyMode && !examMode ? (
        <main className="exam-main">
          <DailyView
            cardsDue={cardsDue}
            onCards={() => (setDailyMode(false), setCardsModule(null), setCardsMode(true))}
            onOpenModule={(id) => {
              const m = chapters.flatMap((c) => c.modules).find((x) => x.id === id);
              if (m) openModule(m);
            }}
            onChanged={() => (refreshDaily(), refreshCourse())}
          />
        </main>
      ) : cardsMode && !examMode ? (
        <main className="exam-main">
          <FlashcardView module={cardsModule} chapters={chapters} onModule={setCardsModule} onChanged={refreshCards} />
        </main>
      ) : examMode ? (
        <main className="exam-main">
          <ExamView
            onOpenModule={(id) => {
              const m = chapters.flatMap((c) => c.modules).find((x) => x.id === id);
              if (m) openModule(m);
            }}
          />
        </main>
      ) : (
      <main ref={mainRef} className={`split ${chatOpen ? '' : 'chat-closed'}`} style={{ gridTemplateColumns: chatOpen ? `${split}% 6px 1fr` : '52px 0 1fr' }}>
        {!chatOpen ? (
          <button className="chat-rail" onClick={() => setChatPref(true)} title="Open the tutor chat">
            <span className="chat-rail-icon">💬</span>
            <span className="chat-rail-label">Tutor</span>
          </button>
        ) : (
        <div className="chat-wrap">
          <button className="chat-hide" onClick={() => setChatPref(false)} title="Hide the tutor and give the lesson more room">
            «
          </button>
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
          welcome={moduleWelcome}
        />
        </div>
        )}
        <div
          className="divider"
          onPointerDown={() => {
            dragging.current = true;
            document.body.classList.add('resizing');
          }}
        />
        <Pane
          sessionId={current ?? ''}
          onLabNode={setLabNode}
          pane={pane}
          concepts={concepts}
          due={due}
          busy={running}
          onTab={setTab}
          onDiagram={setDiagram}
          onHop={setHop}
          onView={setView}
          onPick={(t) => setDraft(t)}
          onPredict={predict}
          onReview={() => sendText('Start my spaced review: quiz me on what is due, mixed together.')}
          onHint={(n) => pane.question && setHintsUsed({ q: pane.question.id, n })}
          onAsk={(t) => sendText(t)}
          onDismissQuestion={() => {
            setPane((p) => ({ ...p, question: undefined }));
            if (current) api.setPane(current, { dismissQuestion: true });
          }}
          onDismissPlan={() => {
            setPane((p) => ({ ...p, plan: undefined }));
            if (current) api.setPane(current, { dismissPlan: true });
          }}
        />
      </main>
      )}
      </div>
    </div>
  );
}
