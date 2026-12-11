import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Question } from '../types';

export function QuestionCard({ q, onPick }: { q: Question; onPick: (text: string) => void }) {
  const [open, setOpen] = useState(true);
  const [showHint, setShowHint] = useState(false);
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
          {q.hint && (showHint ? <p className="hint">Hint: {q.hint}</p> : <button className="link-btn" onClick={() => setShowHint(true)}>Show hint</button>)}
        </div>
      )}
    </div>
  );
}
