import { trackInfo, getTrack } from '../tracks';
import { useEffect, useRef, useState } from 'react';
import type { View } from '../App';
import { api, type CourseChapter, type CourseModule, type CourseSearchHit } from '../api';

const pct = (m: CourseModule) => Math.min(100, Math.round((m.stats.done / Math.max(1, m.stats.target)) * 100));

function chapterProgress(ch: CourseChapter) {
  const core = ch.modules.filter((m) => !m.optional);
  if (!core.length) return 0;
  const done = core.reduce((a, m) => a + Math.min(m.stats.done, m.stats.target), 0);
  const target = core.reduce((a, m) => a + m.stats.target, 0);
  return Math.round((done / Math.max(1, target)) * 100);
}

/** Left sidebar: chapters > modules, each with progress towards its target and a mastery dot. */
export function CourseNav(props: {
  chapters: CourseChapter[];
  currentModule?: string | null;
  open: boolean;
  onClose: () => void;
  onOpen: (m: CourseModule, task?: { item: string; lab?: string }) => void;
  onFree?: () => void;
  freeActive: boolean;
  view: View;
  onShow: (v: Exclude<View, 'session'>) => void;
  cardsDue: number;
  dailyDue: number;
}) {
  const { chapters, currentModule, open, onClose, onOpen, onFree, freeActive, view, onShow, cardsDue, dailyDue } = props;
  const [tools, setTools] = useState(() => localStorage.getItem('labpane.tools') === '1');
  const toggleTools = () => {
    localStorage.setItem('labpane.tools', tools ? '0' : '1');
    setTools(!tools);
  };
  const toolsDue = dailyDue + cardsDue;
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<CourseSearchHit[] | null>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setHits(null);
      return;
    }
    const t = setTimeout(
      () =>
        api
          .searchCourse(term)
          .then((r) => setHits(r.hits))
          .catch(() => setHits([])),
      150,
    );
    return () => clearTimeout(t);
  }, [q]);
  // Keep the open module in view when it changes (e.g. opened from search or Home).
  useEffect(() => {
    if (!currentModule) return;
    const t = setTimeout(() => document.querySelector('.course-nav .module-btn.on')?.scrollIntoView({ block: 'nearest' }), 80);
    return () => clearTimeout(t);
  }, [currentModule]);
  // "/" focuses the topic search from anywhere except a text field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key !== '/' || e.ctrlKey || e.metaKey || el.closest('input, textarea, [contenteditable], .xterm')) return;
      e.preventDefault();
      searchBox.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const pick = (m: CourseModule, h?: CourseSearchHit) => {
    setQ('');
    onOpen(m, h?.item ? { item: h.item, lab: h.lab } : undefined);
  };
  const byId = new Map(chapters.flatMap((c) => c.modules).map((m) => [m.id, m]));
  const WHERE: Record<CourseSearchHit['where'], string> = {
    title: 'Module',
    objective: 'Objective',
    reading: 'Reading',
    card: 'Flashcard',
    lab: 'Lab task',
  };
  const owner = chapters.find((c) => c.modules.some((m) => m.id === currentModule))?.id;
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('labpane.chapters') ?? '{}');
    } catch {
      return {};
    }
  });
  const isOpen = (id: string) => expanded[id] ?? id === owner;
  const toggle = (id: string) => {
    const next = { ...expanded, [id]: !isOpen(id) };
    setExpanded(next);
    localStorage.setItem('labpane.chapters', JSON.stringify(next));
  };
  // Optional (v1.1-only) modules don't count towards course progress.
  const core = chapters.flatMap((c) => c.modules).filter((m) => !m.optional);
  const totalDone = core.filter((m) => m.stats.mastered).length;
  const total = core.length;

  return (
    <aside className={`course-nav ${open ? 'open' : ''}`} aria-label="Course">
      <div className="course-head">
        <div>
          <div className="course-title">
            {trackInfo().name} course <span className="muted small">{trackInfo().version}</span>
          </div>
          <div className="muted small">
            {totalDone}/{total} modules mastered
          </div>
        </div>
        <button className="icon-btn nav-close" onClick={onClose} aria-label="Hide course menu" title="Hide menu">
          «
        </button>
      </div>
      <button className={`home-btn ${view === 'home' ? 'on' : ''}`} onClick={() => onShow('home')}>
        ⌂ Home
      </button>
      <div className="nav-search" role="search">
        <input
          ref={searchBox}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQ('');
            if (e.key === 'Enter' && hits?.[0]) {
              const m = byId.get(hits[0].module);
              if (m) pick(m, hits[0]);
            }
          }}
          placeholder="Find a topic…  ( / )"
          aria-label="Find a topic in the course"
        />
      </div>
      {hits && (
        <nav className="search-hits" aria-label="Search results" aria-live="polite">
          {hits.length === 0 && <div className="muted small search-none">Nothing found for “{q.trim()}”.</div>}
          {hits.map((h) => {
            const m = byId.get(h.module);
            return (
              <button key={h.item ?? h.module} className={`search-hit ${h.where === 'lab' ? 'lab-hit' : ''} ${h.module === currentModule && !h.item ? 'on' : ''}`} onClick={() => m && pick(m, h)}>
                <span className="search-title">
                  {m && <span className={`mastery ${m.stats.mastered ? 'mastered' : m.stats.attempts ? 'started' : ''}`} aria-hidden />}
                  {h.title}
                </span>
                <span className="search-where">
                  {WHERE[h.where]} · {h.chapter}
                </span>
                {h.where !== 'title' && <span className="search-snippet">{h.snippet}</span>}
              </button>
            );
          })}
        </nav>
      )}
      <nav className="chapters" hidden={!!hits}>
        {chapters.map((ch, i) => (
          <div key={ch.id} className="chapter">
            <button className="chapter-btn" onClick={() => toggle(ch.id)} aria-expanded={isOpen(ch.id)} title={ch.summary}>
              <span className="chapter-num">{i + 1}</span>
              <span className="chapter-name">{ch.title}</span>
              <span className="chapter-pct">{chapterProgress(ch)}%</span>
              <span className="caret">{isOpen(ch.id) ? '▾' : '▸'}</span>
            </button>
            {isOpen(ch.id) && (
              <ul className="modules">
                {ch.modules.map((m) => (
                  <li key={m.id}>
                    <button
                      className={`module-btn ${m.id === currentModule ? 'on' : ''} ${m.optional ? 'optional' : ''}`}
                      onClick={() => onOpen(m)}
                      title={`${m.optional ? 'Optional: v1.1 exam only, not in v2.0. Does not count towards course progress.\n\n' : ''}${m.objectives.join('\n')}\n\n${m.items} written items${m.labs ? `, ${m.labs} labs` : ''}${m.drills ? ', endless drills' : ''}`}
                    >
                      <span className={`mastery ${m.stats.mastered ? 'mastered' : m.stats.attempts ? 'started' : ''}`} aria-hidden />
                      <span className="module-name">
                        {m.title}
                        {m.proof && (
                          <span className={`proof-tag ${m.proof}`} title={m.proof === 'retained' ? 'Proven, and passed again two weeks later' : 'Proven: passed the Prove it check and its incidents'}>
                            ★
                          </span>
                        )}
                        {m.labs > 0 && <span className="lab-tag">lab</span>}
                        {m.optional && <span className="lab-tag v11-tag">v1.1</span>}
                      </span>
                      <span className="module-count">
                        {Math.min(m.stats.done, m.stats.target)}/{m.stats.target}
                      </span>
                      <span className="module-bar">
                        <span style={{ width: `${pct(m)}%` }} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </nav>
      <div className={`tools ${tools ? 'open' : ''}`}>
        <button className="tools-head" onClick={toggleTools} aria-expanded={tools}>
          <span>{tools ? '▾' : '▸'} Study tools</span>
          {!tools && toolsDue > 0 && <span className="nav-badge">{toolsDue}</span>}
        </button>
        {tools && (
          <div className="tools-list">
            <button
              className={`tool-btn ${view === 'daily' ? 'on' : ''}`}
              onClick={() => onShow('daily')}
              title="A mixed set from the modules you started, about 15 minutes"
            >
              ☀ Today's practice
              {dailyDue > 0 && <span className="nav-badge">{dailyDue}</span>}
            </button>
            <button className={`tool-btn ${view === 'cards' ? 'on' : ''}`} onClick={() => onShow('cards')} title="Spaced-repetition cards for facts">
              🃏 Flashcards
              {cardsDue > 0 && <span className="nav-badge">{cardsDue}</span>}
            </button>
            {getTrack() === 'ccna' && (
              <button
                className={`tool-btn ${view === 'speed' ? 'on' : ''}`}
                onClick={() => onShow('speed')}
                title="Subnetting and number drills against the clock"
              >
                ⚡ Speed drills
              </button>
            )}
            <button className={`tool-btn ${view === 'exam' ? 'on' : ''}`} onClick={() => onShow('exam')} title="Timed exam across the whole course">
              ⏱ Mock exam
            </button>
            {onFree && (
            <button className={`tool-btn ${freeActive ? 'on' : ''}`} onClick={onFree} title="Ask the tutor anything, outside a module">
              💬 Free chat with the tutor
            </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
