import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Question } from '../types';

export function QuestionCard({ q, onPick, onHint }: { q: Question; onPick: (text: string) => void; onHint: (opened: number) => void }) {
  const [open, setOpen] = useState(true);
  const [shown, setShown] = useState(0);
  const hints = q.hints ?? ((q as any).hint ? [(q as any).hint as string] : []); // v1 panes stored a single hint
  const more = () => {
    setShown(shown + 1);
    onHint(shown + 1);
  };
  return (
    <div className={`question ${open ? '' : 'collapsed'}`}>
      <div className="question-head" onClick={() => setOpen(!open)}>
        <span className="question-tag">{q.kind === 'mcq' ? 'Pick one' : q.kind === 'cli' ? 'Type the commands' : 'Your turn'}</span>
        <span className="muted small">Answer in the chat, thinking out loud</span>
        <span className="question-toggle">{open ? '▾' : '▴'}</span>
      </div>
      {open && (
        <div className="question-body">
          <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{q.prompt}</ReactMarkdown></div>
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
