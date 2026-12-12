import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PaneState } from '../types';
import { DISCUSS_PROMPT, StepBar, markRead } from './StepBar';
import { BOARD_PROMPT } from './BoardView';

/** The module's short lesson. Read first, then practise. */
export function ReadView(props: { pane: PaneState; busy: boolean; onAsk: (text: string) => void; onTab: (t: PaneState['activeTab']) => void }) {
  const { pane, busy, onAsk, onTab } = props;
  const p = pane.practice;
  if (!p?.reading) return <div className="empty">This module has no reading yet. Ask the tutor to teach it.</div>;
  return (
    <div className="reading">
      <StepBar pane={pane} at="read" busy={busy} onTab={onTab} onAsk={onAsk} />
      <div className="reading-head">
        <span className="reading-kicker">Read first · about 3 minutes</span>
        <h2>{p.moduleTitle}</h2>
      </div>
      <div className="md reading-body">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{p.reading}</ReactMarkdown>
      </div>
      <div className="reading-actions">
        <button
          className="btn"
          disabled={busy}
          onClick={() => {
            markRead(p.module);
            localStorage.setItem(`labpane:disc:${p.module}`, '1');
            window.dispatchEvent(new Event('labpane:steps'));
            onAsk(DISCUSS_PROMPT);
          }}
        >
          Done reading: discuss it with the tutor
        </button>
        <button className="btn ghost" disabled={busy} onClick={() => (pane.board ? onTab('board') : onAsk(BOARD_PROMPT))}>
          {pane.board ? 'Open the whiteboard lesson' : 'Walk me through it on the whiteboard'}
        </button>
        <button className="btn ghost" onClick={() => { markRead(p.module); onTab('practice'); }}>Skip to practice</button>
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
