import { useState } from 'react';
import { md } from '../md';
import type { Question } from '../types';

/** The tutor's pinned question. Options fill the chat box; the learner adds their reasoning and sends. */
export function QuestionCard({ q, onPick, onHint, onDismiss, startCollapsed }: { q: Question; onPick: (text: string) => void; onHint: (opened: number) => void; onDismiss: () => void; startCollapsed?: boolean }) {
  const [open, setOpen] = useState(!startCollapsed);
  const [shown, setShown] = useState(0);
  const hints = q.hints ?? (q.hint ? [q.hint] : []);
  const more = () => {
    setShown(shown + 1);
    onHint(shown + 1);
  };
  return (
    <div className={`question ${open ? '' : 'collapsed'}`}>
      <div className="question-head">
        <button type="button" className="question-open" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="question-tag">{q.kind === 'mcq' ? 'Pick one' : q.kind === 'cli' ? 'Type the commands' : 'Your turn'}</span>
          <span className="muted small question-how">
            {open ? (q.options ? 'Tap an option, add why, then send it in the chat' : 'Answer in the chat, thinking out loud') : q.prompt.replace(/[*`_#>]/g, '').slice(0, 80)}
          </span>
          <span className="question-toggle">{open ? '▾' : '▴'}</span>
        </button>
        <button type="button" className="icon-btn question-close" onClick={onDismiss} title="Put this question away" aria-label="Put this question away">
          ×
        </button>
      </div>
      {open && (
        <div className="question-body">
          <div className="md">{md(q.prompt)}</div>
          {q.options && (
            <div className="options">
              {q.options.map((o, i) => (
                <button key={i} className="option" onClick={() => onPick(`${String.fromCharCode(65 + i)}) ${o}\n\nMy reasoning: `)}>
                  <b>{String.fromCharCode(65 + i)}</b> {o}
                </button>
              ))}
            </div>
          )}
          {hints.slice(0, shown).map((h, i) => (
            <p key={i} className="hint">Hint {i + 1}: {h}</p>
          ))}
          {shown < hints.length && (
            <button className="link-btn" onClick={more}>
              {shown === 0 ? 'Show a hint' : 'Another hint'} ({shown + 1} of {hints.length})
            </button>
          )}
        </div>
      )}
    </div>
  );
}
