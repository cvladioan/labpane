import { useCallback, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { api, type FlashCard, type FlashGrade, type FlashStats } from '../api';
import type { CourseChapter } from '../api';

const GRADES: { g: FlashGrade; label: string; key: string }[] = [
  { g: 'again', label: 'Again', key: '1' },
  { g: 'hard', label: 'Hard', key: '2' },
  { g: 'good', label: 'Good', key: '3' },
  { g: 'easy', label: 'Easy', key: '4' },
];

const Md = ({ text }: { text: string }) => (
  <ReactMarkdown components={{ p: ({ children }) => <p>{children}</p> }}>{text}</ReactMarkdown>
);

/**
 * Flashcards: today's due reviews plus new cards (20 a day across the course, or a whole module's deck).
 * Space flips, 1-4 grade. A card graded Again comes back later in the same sitting.
 */
export function FlashcardView(props: { module: string | null; chapters: CourseChapter[]; onModule: (id: string | null) => void; onChanged: () => void }) {
  const { module, chapters, onModule, onChanged } = props;
  const [queue, setQueue] = useState<FlashCard[] | null>(null);
  const [stats, setStats] = useState<FlashStats | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();

  const load = useCallback(() => {
    setQueue(null);
    setFlipped(false);
    setDone(0);
    api
      .flashcards(module ?? undefined)
      .then((q) => {
        setQueue([...q.due, ...q.new]);
        setStats(q.stats);
      })
      .catch((e) => setErr(String(e?.message ?? e)));
  }, [module]);
  useEffect(load, [load]);

  const card = queue?.[0];
  const grade = useCallback(
    async (g: FlashGrade) => {
      if (!card || !flipped || busy) return;
      setBusy(true);
      try {
        const r = await api.flashGrade(card.id, g);
        setStats(r.stats);
        setDone((d) => d + 1);
        setQueue((q) => {
          if (!q) return q;
          const rest = q.slice(1);
          // Still in a short learning step (minutes): show it again after a few other cards.
          if (r.intervalDays < 1) {
            const again = { ...card, isNew: false, intervals: r.intervals };
            const at = Math.min(rest.length, 4);
            return [...rest.slice(0, at), again, ...rest.slice(at)];
          }
          return rest;
        });
        setFlipped(false);
        onChanged();
      } catch (e: any) {
        setErr(String(e?.message ?? e));
      } finally {
        setBusy(false);
      }
    },
    [card, flipped, busy, onChanged],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, select')) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (!flipped) setFlipped(true);
        else if (e.key === 'Enter') grade('good');
        return;
      }
      const g = GRADES.find((x) => x.key === e.key);
      if (g && flipped) grade(g.g);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flipped, grade]);

  const modules = useMemo(() => chapters.flatMap((c) => c.modules.map((m) => ({ ...m, chapter: c.title }))).filter((m) => stats?.perModule[m.id]), [chapters, stats]);
  const moduleTitle = modules.find((m) => m.id === module)?.title;
  const left = queue?.length ?? 0;
  const newLeft = queue?.filter((c) => c.isNew).length ?? 0;

  return (
    <div className="cards">
      <div className="cards-head">
        <div>
          <span className="reading-kicker">Flashcards{module ? ' · one module' : ' · whole course'}</span>
          <h2>{module ? moduleTitle ?? module : "Today's cards"}</h2>
        </div>
        <div className="cards-counts">
          {queue && (
            <>
              <span className="pill due">{left - newLeft} review</span>
              <span className="pill new">{newLeft} new</span>
              <span className="pill">{done} done</span>
            </>
          )}
        </div>
      </div>
      {err && <div className="error">{err}</div>}

      {queue === null && !err && <div className="empty">Loading cards…</div>}

      {card && (
        <div className={`flashcard ${flipped ? 'flipped' : ''}`} onClick={() => !flipped && setFlipped(true)}>
          <div className="flash-meta">
            <span>{card.moduleTitle}</span>
            {card.isNew ? <span className="pill new">new</span> : card.lapses > 0 ? <span className="pill due">missed {card.lapses}×</span> : null}
          </div>
          <div className="flash-front md">
            <Md text={card.front} />
          </div>
          {flipped ? (
            <div className="flash-back md">
              <Md text={card.back} />
            </div>
          ) : (
            <button className="btn flip-btn" onClick={() => setFlipped(true)}>
              Show answer <kbd>Space</kbd>
            </button>
          )}
        </div>
      )}
      {card && flipped && (
        <div className="grade-row">
          {GRADES.map((x) => (
            <button key={x.g} className={`grade-btn ${x.g}`} disabled={busy} onClick={() => grade(x.g)}>
              <span className="grade-label">
                {x.label} <kbd>{x.key}</kbd>
              </span>
              <span className="grade-iv">{card.intervals[x.g]}</span>
            </button>
          ))}
        </div>
      )}
      {card && flipped && <p className="cards-hint">Be honest: "Again" if you could not say it before flipping. The card comes back in a few minutes.</p>}

      {queue && !card && (
        <div className="cards-done">
          <div className="cards-done-big">✓</div>
          <h3>{done ? `Done for now: ${done} card${done === 1 ? '' : 's'} reviewed` : 'Nothing due right now'}</h3>
          {stats && !module && (
            <p className="muted">
              {stats.newLeftToday === 0
                ? `You've started today's ${stats.newToday} new cards. Reviews come back when they are due; to learn more now, pick a module below.`
                : 'Pick a module below to learn its whole deck.'}
            </p>
          )}
          {module && (
            <button className="btn ghost" onClick={() => onModule(null)}>
              Back to today's cards across the course
            </button>
          )}
        </div>
      )}

      {stats && (
        <div className="cards-stats">
          <div className="stat-card">
            <b>{stats.learned}</b>
            <span>of {stats.total} cards started</span>
          </div>
          <div className="stat-card">
            <b>{stats.mature}</b>
            <span>well known (21+ days)</span>
          </div>
          <div className="stat-card">
            <b>{stats.reviewedToday}</b>
            <span>reviews today{stats.reviewedToday ? ` · ${Math.round(((stats.reviewedToday - stats.againToday) / stats.reviewedToday) * 100)}% right` : ''}</span>
          </div>
        </div>
      )}

      {stats && (
        <details className="decks" open={!card}>
          <summary>Decks by module</summary>
          <ul>
            {modules.map((m) => {
              const p = stats.perModule[m.id];
              return (
                <li key={m.id}>
                  <button className={`deck ${module === m.id ? 'on' : ''}`} onClick={() => onModule(m.id)}>
                    <span className="deck-title">{m.title}</span>
                    <span className="deck-count">
                      {p.learned}/{p.total}
                    </span>
                    <span className="module-bar">
                      <span style={{ width: `${(p.learned / p.total) * 100}%` }} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
