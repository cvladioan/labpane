import { TRACKS, getTrack, setTrack } from './tracks';
import { useStudyReminder } from './components/Goals';
import { TutorSettingsButton } from './components/TutorSettings';
import { DisplaySettingsButton } from './components/DisplaySettings';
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
import { StudyRecord } from './components/StudyRecord';
import { dailyApi } from './api';
import { Home } from './components/Home';
import { REVIEW_PROMPT, STARTERS } from './prompts';
import { useDismiss } from './useDismiss';
import { AccountButton } from './components/Account';
import { useTutor, userKey } from './me';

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

const VIEWS = ['home', 'exam', 'cards', 'daily', 'speed', 'record'] as const;
export type View = (typeof VIEWS)[number] | 'session';
const VIEW_TITLE: Record<Exclude<View, 'session'>, string> = { home: 'Home', exam: 'Mock exam', cards: 'Flashcards', daily: "Today's practice", speed: 'Speed drills', record: 'Study record' };

const emptyPane: PaneState = { activeTab: 'topology', diagrams: [] };

export default function App() {
  const tutor = useTutor(); // only the owner account has the AI tutor
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  // Which screen is in front: Home, a session (module or free chat), or one of the study tools.
  useStudyReminder();
  const [view, setView] = useState<View>(() => {
    if (localStorage.getItem(userKey('labpane.exam'))) return 'exam';
    const h = location.hash.slice(1);
    if ((VIEWS as readonly string[]).includes(h)) return h as View;
    return h ? 'session' : 'home';
  });
  const [current, setCurrent] = useState<string | null>(() => {
    const h = location.hash.slice(1);
    return h && !(VIEWS as readonly string[]).includes(h) ? h : null;
  });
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
  useDismiss(menu, useCallback(() => setMenu(false), []), pickerRef);
  const [chapters, setChapters] = useState<CourseChapter[]>([]);
  // Tutor column: auto (open once there is a conversation, or in free chat) unless the learner toggled it.
  const [chatPref, setChatPref] = useState<boolean | null>(null);
  const [cardsModule, setCardsModule] = useState<string | null>(null);
  const [cardsDue, setCardsDue] = useState(0);
  const refreshCards = useCallback(() => {
    api.flashStats().then((st) => setCardsDue(st.due + st.newLeftToday)).catch(() => {});
  }, []);
  useEffect(refreshCards, [refreshCards]);
  const [dailyDue, setDailyDue] = useState(0);
  const refreshDaily = useCallback(() => {
    dailyApi.count().then((r) => setDailyDue(r.due)).catch(() => {});
  }, []);
  useEffect(refreshDaily, [refreshDaily]);
  // The Read tab's "Learn the flashcards" button.
  useEffect(() => {
    const on = (e: Event) => {
      setCardsModule((e as CustomEvent<string | null>).detail ?? null);
      setView('cards');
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
  // The session's track wins; on Home and other views the topbar switch decides.
  const [pickedTrack, setPickedTrack] = useState<string>(getTrack());
  useEffect(() => {
    const on = (e: Event) => setPickedTrack((e as CustomEvent).detail);
    window.addEventListener('labpane:track', on);
    return () => window.removeEventListener('labpane:track', on);
  }, []);
  const track = (view === 'session' ? currentSession?.track : undefined) ?? pickedTrack;
  if (track !== getTrack()) setTrack(track);
  const currentModule = currentSession?.module;

  const refreshCourse = useCallback(() => api.course(track).then((c) => setChapters(c.chapters)).catch(() => {}), [track]);
  useEffect(() => {
    refreshCourse();
  }, [refreshCourse, pane.practice?.stats?.attempts, pane.practice?.stats?.done]);
  // While a lab console is open on a laptop-size screen, the course menu folds away to give the console room.
  // The ☰ button brings it back for this lab without changing the saved preference.
  const labFocus = view === 'session' && pane.activeTab === 'lab' && !!pane.lab?.deployedAt && window.innerWidth > 900 && window.innerWidth < 1700;
  const [labPeek, setLabPeek] = useState(false);
  useEffect(() => {
    if (!labFocus) setLabPeek(false);
  }, [labFocus]);
  const navShown = navOpen && (!labFocus || labPeek);
  const toggleNav = (v = !navShown) => {
    if (labFocus) {
      setLabPeek(v);
      if (v && !navOpen) setNavOpen(true);
      return;
    }
    setNavOpen(v);
    if (window.innerWidth > 900) localStorage.setItem('labpane.nav', v ? '1' : '0');
  };

  // "/" finds a topic even while the menu is folded for a lab: open it, then focus the search.
  useEffect(() => {
    if (navShown) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key !== '/' || e.ctrlKey || e.metaKey || el.closest('input, textarea, [contenteditable], .xterm')) return;
      e.preventDefault();
      toggleNav(true);
      setTimeout(() => document.querySelector<HTMLInputElement>('.nav-search input')?.focus(), 50);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const refreshSessions = useCallback(() => api.sessions().then(setSessions), []);
  const refreshDue = useCallback(() => api.review(track).then((d) => setDue(d.length)), [track]);

  // Pick or create a session on first load.
  useEffect(() => {
    api.sessions().then(async (list) => {
      setSessions(list);
      if (current && list.some((s) => s.id === current)) return;
      // An unknown or deleted session in the address: go Home, keep the latest session ready behind it.
      if (current) setView('home');
      setCurrent(list[0]?.id ?? null);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Load the session and follow its live events.
  useEffect(() => {
    if (!current) return;
    setChatPref(null);
    let cancelled = false;
    setStreaming('');
    setActivity([]);
    setError(undefined);
    api.get(current).then(
      (d) => {
        if (cancelled) return;
        setMessages(d.messages);
        setPane(d.pane);
        setRunning(d.running);
      },
      () => {
        // Not this account's session (or deleted): go Home instead of a blank screen.
        if (cancelled) return;
        setCurrent(null);
        setView('home');
      },
    );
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

  // Spaced review runs in its own session, so it never takes over the module you are studying.
  const REVIEW_TITLE = 'Spaced review';
  const startReview = async () => {
    setError(undefined);
    try {
      const s = sessions.find((x) => !x.module && x.title === REVIEW_TITLE) ?? (await api.create(track, REVIEW_TITLE));
      await api.send(s.id, REVIEW_PROMPT);
      await refreshSessions();
      setChatPref(true);
      setCurrent(s.id);
      setView('session');
    } catch (e: any) {
      setError(e.message);
    }
  };

  // Prove it teach-back: the pane asks to open the tutor session it just started.
  useEffect(() => {
    const open = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      refreshSessions().then(() => {
        setChatPref(true);
        setCurrent(id);
        setView('session');
      });
    };
    window.addEventListener('labpane:open-session', open);
    return () => window.removeEventListener('labpane:open-session', open);
  }, [refreshSessions]);

  const newSession = async () => {
    const s = await api.create(track);
    await refreshSessions();
    setCurrent(s.id);
    setView('session');
    setMenu(false);
  };
  // The address bar follows the screen, so reload and Back land in the same place.
  useEffect(() => {
    const h = view === 'session' ? current ?? '' : view;
    if (location.hash.slice(1) !== h) history.replaceState(null, '', h ? `#${h}` : location.pathname);
  }, [view, current]);
  const show = (v: View) => {
    if (window.innerWidth <= 900) toggleNav(false);
    setView(v);
  };

  /** Open a module's session (made on first visit), optionally on a given tab. */
  const openModule = async (m: CourseModule, tab?: PaneState['activeTab'], task?: { item: string; lab?: string }) => {
    if (window.innerWidth <= 900) toggleNav(false);
    let id = m.session && sessions.some((s) => s.id === m.session) ? m.session : null;
    if (!id) {
      id = (await api.createModule(track, m.id)).id;
      await refreshSessions();
      refreshCourse();
    }
    if (task) {
      // A lab task from search: make it the current item and start its lab, like Start in the Lab tab.
      try {
        let r = await api.practicePick(id, task.item, 'lab');
        if (task.lab && !(r.pane.lab?.id === task.lab && r.pane.lab.deployedAt)) {
          await api.labDeploy(id, task.lab).catch(() => {});
        }
        r = { pane: (await api.get(id)).pane };
        if (id === current) setPane(r.pane);
      } catch {
        /* falls back to just opening the module */
      }
    } else if (tab) await api.setPane(id, { activeTab: tab }).catch(() => {});
    if (id === current && tab && !task) setPane((p) => ({ ...p, activeTab: tab }));
    setCurrent(id);
    setView('session');
  };
  const openFree = async () => {
    if (window.innerWidth <= 900) toggleNav(false);
    const free = sessions.find((s) => !s.module);
    if (free) return setCurrent(free.id), setView('session');
    await newSession();
  };

  const removeSession = async (id: string) => {
    if (!confirm('Delete this session? Your progress map is kept.')) return;
    await api.remove(id);
    const list = await api.sessions();
    setSessions(list);
    if (id === current) {
      setCurrent(list[0]?.id ?? null);
      if (!list.length) setView('home');
    }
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
  const setTopoView = (view: TopoView) => {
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
  const chatOpen = tutor && (chatPref ?? ((messages.length > 0 || !!streaming || running || !currentModule) && !(phone && pane.activeTab === 'lab')));
  const title = view === 'session' ? currentSession?.title ?? 'Labpane' : VIEW_TITLE[view];
  const mod = currentModule ? chapters.flatMap((c) => c.modules).find((m) => m.id === currentModule) : undefined;
  const moduleWelcome = mod && {
    title: mod.title,
    text: 'Start with the short lesson on the Read tab, then work through the Practice tab. Bring the tutor in whenever you want something explained. In this module you will:',
    objectives: mod.objectives,
    starters: STARTERS.map((x) => x.text),
  };

  return (
    <div className="app">
      <a href="#main" className="skip-link" onClick={(e) => (e.preventDefault(), (document.getElementById('main') ?? document.querySelector<HTMLElement>('main'))?.focus())}>
        Skip to the lesson
      </a>
      <header className="topbar">
        <button className={`icon-btn nav-toggle ${navShown ? 'on' : ''}`} onClick={() => toggleNav()} aria-label="Course menu" title="Course menu">
          ☰
        </button>
        <div className="brand">
          <img src="/favicon.svg" alt="" width={22} height={22} />
          <span>Labpane</span>
          <select
            className="track track-switch"
            value={track}
            aria-label="Study track"
            title="Switch course"
            onChange={(e) => {
              setTrack(e.target.value);
              setView('home');
            }}
          >
            {Object.values(TRACKS).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="session-picker" ref={pickerRef}>
          <button className="session-current" onClick={() => setMenu(!menu)} title={title}>
            <span>{title}</span> ▾
          </button>
          {menu && (
            <div className="session-menu">
              <button className="session-item new" onClick={() => (setView('home'), setMenu(false))}>⌂ Home</button>
              {tutor && <button className="session-item new" onClick={newSession}>+ New free session</button>}
              {sessions.map((s) => (
                <div key={s.id} className={`session-item ${s.id === current ? 'on' : ''}`}>
                  <button onClick={() => (setCurrent(s.id), setView('session'), setMenu(false))}>
                    {s.module && <span className="session-kind">module</span>}
                    {s.title}
                  </button>
                  <button className="icon-btn" onClick={() => removeSession(s.id)} aria-label="Delete">×</button>
                </div>
              ))}
            </div>
          )}
        </div>
        {tutor && due > 0 && (
          <button className="btn small review-btn" disabled={running} onClick={startReview} title="Opens your spaced review in its own session; your module stays as it is">
            Review · {due} due
          </button>
        )}
        <DisplaySettingsButton />
        {tutor && <TutorSettingsButton />}
        <AccountButton />
      </header>
      <div className={`body ${navShown ? 'nav-open' : ''}`}>
      {navShown && (
        <CourseNav
          chapters={chapters}
          currentModule={view === 'session' ? currentModule : null}
          open={navShown}
          onClose={() => toggleNav(false)}
          onOpen={(m, task) => openModule(m, task ? 'lab' : undefined, task)}
          onFree={tutor ? openFree : undefined}
          freeActive={view === 'session' && !!currentSession && !currentModule}
          view={view}
          onShow={(v) => (v === 'daily' && refreshDaily(), v === 'cards' && setCardsModule(null), show(v))}
          cardsDue={cardsDue}
          dailyDue={dailyDue}
        />
      )}
      {view === 'home' || (view === 'session' && !current) ? (
        <main className="exam-main" id="main" tabIndex={-1}>
          <Home
            key={track}
            chapters={chapters}
            sessions={sessions}
            cardsDue={cardsDue}
            dailyDue={dailyDue}
            onOpenModule={openModule}
            onShow={show}
            onFree={tutor ? openFree : undefined}
          />
        </main>
      ) : view === 'record' ? (
        <main className="exam-main" id="main" tabIndex={-1}>
          <StudyRecord onBack={() => show('home')} />
        </main>
      ) : view === 'speed' ? (
        <main className="exam-main" id="main" tabIndex={-1}>
          <SpeedDrillView />
        </main>
      ) : view === 'daily' ? (
        <main className="exam-main" id="main" tabIndex={-1}>
          <DailyView
            cardsDue={cardsDue}
            onCards={() => (setCardsModule(null), setView('cards'))}
            onOpenModule={(id) => {
              const m = chapters.flatMap((c) => c.modules).find((x) => x.id === id);
              if (m) openModule(m);
            }}
            onChanged={() => (refreshDaily(), refreshCourse())}
          />
        </main>
      ) : view === 'cards' ? (
        <main className="exam-main" id="main" tabIndex={-1}>
          <FlashcardView module={cardsModule} chapters={chapters} onModule={setCardsModule} onChanged={refreshCards} />
        </main>
      ) : view === 'exam' ? (
        <main className="exam-main" id="main" tabIndex={-1}>
          <ExamView
            onOpenModule={(id) => {
              const m = chapters.flatMap((c) => c.modules).find((x) => x.id === id);
              if (m) openModule(m);
            }}
          />
        </main>
      ) : (
      <main ref={mainRef} className={`split ${chatOpen ? '' : 'chat-closed'}`} style={{ gridTemplateColumns: chatOpen ? `${split}% 6px 1fr` : tutor ? '52px 0 1fr' : '0 0 1fr' }}>
        {!tutor ? (
          <span />
        ) : !chatOpen ? (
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
          onView={setTopoView}
          onPick={(t) => (setDraft(t), setChatPref(true))}
          onPredict={predict}
          onReview={startReview}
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
