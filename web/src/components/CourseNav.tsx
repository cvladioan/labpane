import { useState } from 'react';
import type { CourseChapter, CourseModule } from '../api';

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
  onOpen: (m: CourseModule) => void;
  onFree: () => void;
  freeActive: boolean;
  onExam: () => void;
  examActive: boolean;
  onCards: () => void;
  cardsActive: boolean;
  cardsDue: number;
  onDaily: () => void;
  dailyActive: boolean;
  dailyDue: number;
  onSpeed: () => void;
  speedActive: boolean;
}) {
  const { chapters, currentModule, open, onClose, onOpen, onFree, freeActive, onExam, examActive, onCards, cardsActive, cardsDue, onDaily, dailyActive, dailyDue, onSpeed, speedActive } = props;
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
          <div className="course-title">CCNA course <span className="muted small">v2.0</span></div>
          <div className="muted small">
            {totalDone}/{total} modules mastered
          </div>
        </div>
        <button className="icon-btn nav-close" onClick={onClose} aria-label="Hide course menu" title="Hide menu">
          «
        </button>
      </div>
      <nav className="chapters">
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
      <button className={`free-btn exam-btn ${dailyActive ? 'on' : ''}`} onClick={onDaily}>
        ☀ Today's practice{dailyDue > 0 && <span className="nav-badge">{dailyDue}</span>}
      </button>
      <button className={`free-btn exam-btn ${speedActive ? 'on' : ''}`} onClick={onSpeed}>
        ⚡ Speed drills
      </button>
      <button className={`free-btn exam-btn ${cardsActive ? 'on' : ''}`} onClick={onCards}>
        🃏 Flashcards{cardsDue > 0 && <span className="nav-badge">{cardsDue}</span>}
      </button>
      <button className={`free-btn exam-btn ${examActive ? 'on' : ''}`} onClick={onExam}>
        ⏱ Mock exam
      </button>
      <button className={`free-btn ${freeActive ? 'on' : ''}`} onClick={onFree}>
        Free chat with the tutor
      </button>
    </aside>
  );
}
