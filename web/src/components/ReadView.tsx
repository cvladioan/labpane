import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PaneState } from '../types';

/** The module's short lesson. Read first, then practise. */
export function ReadView(props: { pane: PaneState; busy: boolean; onAsk: (text: string) => void; onTab: (t: PaneState['activeTab']) => void }) {
  const { pane, busy, onAsk, onTab } = props;
  const p = pane.practice;
  if (!p?.reading) return <div className="empty">This module has no reading yet. Ask the tutor to teach it.</div>;
  return (
    <div className="reading">
      <div className="reading-head">
        <span className="reading-kicker">Read first · about 3 minutes</span>
        <h2>{p.moduleTitle}</h2>
      </div>
      <div className="md reading-body">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{p.reading}</ReactMarkdown>
      </div>
      <div className="reading-actions">
        <button className="btn" onClick={() => onTab('practice')}>I've read it: start practising</button>
        <button className="btn ghost" disabled={busy} onClick={() => onAsk('Teach me this module from the reading, one idea at a time with an example on the map. Explain first, then ask me one easy question about what you just showed.')}>
          Walk me through it with the tutor
        </button>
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
