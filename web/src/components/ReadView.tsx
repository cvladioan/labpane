import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PaneState } from '../types';
import { DISCUSS_PROMPT, StepBar, markRead } from './StepBar';
import { BOARD_PROMPT } from './BoardView';
import { useTutor, userKey } from '../me';
import { ReadAloud } from './ReadAloud';
import { useRef } from 'react';

/** The module's short lesson. Read first, then practise. */
export function ReadView(props: { pane: PaneState; busy: boolean; onAsk: (text: string) => void; onTab: (t: PaneState['activeTab']) => void }) {
  const { pane, busy, onAsk, onTab } = props;
  const p = pane.practice;
  const tutor = useTutor();
  const body = useRef<HTMLDivElement>(null);
  if (!p?.reading) return <div className="empty">This module has no reading yet. Ask the tutor to teach it.</div>;
  return (
    <div
      className="reading"
      onScroll={(e) => {
        // Scrolled to the end of the lesson: count it as read (Home's Continue then moves on to practice).
        const el = e.currentTarget;
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 40 && !localStorage.getItem(userKey(`labpane:read:${p.module}`))) {
          markRead(p.module);
          window.dispatchEvent(new Event('labpane:steps'));
        }
      }}
    >
      <StepBar pane={pane} at="read" busy={busy} onTab={onTab} onAsk={onAsk} />
      <div className="reading-head">
        <span className="reading-kicker">Read first · about 3 minutes</span>
        <h2>{p.moduleTitle}</h2>
        <ReadAloud target={body} resetKey={p.module} />
      </div>
      <div className="md reading-body" ref={body}>
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{p.reading}</ReactMarkdown>
      </div>
      <div className="reading-actions">
        {tutor && <button
          className="btn"
          disabled={busy}
          onClick={() => {
            markRead(p.module);
            localStorage.setItem(userKey(`labpane:disc:${p.module}`), '1');
            window.dispatchEvent(new Event('labpane:steps'));
            onAsk(DISCUSS_PROMPT);
          }}
        >
          Done reading: discuss it with the tutor
        </button>}
        {(tutor || pane.board) && (
          <button className="btn ghost" disabled={busy} onClick={() => (pane.board ? onTab('board') : onAsk(BOARD_PROMPT))}>
            {pane.board ? 'Open the whiteboard lesson' : 'Walk me through it on the whiteboard'}
          </button>
        )}
        <button className={tutor ? 'btn ghost' : 'btn'} onClick={() => { markRead(p.module); onTab('practice'); }}>{tutor ? 'Skip to practice' : 'Done reading: start the practice'}</button>
        <button className="btn ghost" onClick={() => window.dispatchEvent(new CustomEvent('labpane:cards', { detail: p.module }))}>
          Learn its flashcards
        </button>
        {p.topology && (
          <button className="btn ghost" onClick={() => onTab('topology')}>Open the map</button>
        )}
      </div>
    </div>
  );
}
