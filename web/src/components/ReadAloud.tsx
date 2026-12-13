import { useEffect, useRef, useState } from 'react';
import { pickVoice } from '../display';

const RATE_KEY = 'labpane.readRate';

/** Plain spoken text of one block: markdown already rendered, so only tidy what a voice trips over. */
function spoken(el: Element) {
  return (el.textContent ?? '')
    .replace(/\s+/g, ' ')
    .replace(/->|→/g, ' to ')
    .replace(/\//g, ' slash ')
    .trim();
}

/**
 * Reads the lesson aloud with the browser's voice, one block at a time, marking the block being read.
 * `target` is the container whose paragraphs, headings, list items and table rows are read (code blocks are skipped).
 */
export function ReadAloud({ target, resetKey }: { target: React.RefObject<HTMLElement | null>; resetKey: string }) {
  const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : undefined;
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [rate, setRate] = useState(() => Number(localStorage.getItem(RATE_KEY)) || 1);
  const run = useRef(0); // bumps to stop the current read-through
  const marked = useRef<Element | null>(null);

  const unmark = () => {
    marked.current?.classList.remove('speaking');
    marked.current = null;
  };
  const stop = () => {
    run.current++;
    synth?.cancel();
    unmark();
    setState('idle');
  };
  useEffect(() => stop, [resetKey]); // a new module, or leaving the tab, stops the voice

  if (!synth) return null;

  const play = () => {
    const root = target.current;
    if (!root) return;
    const blocks = [...root.querySelectorAll('h1,h2,h3,h4,p,li,tr')].filter((el) => !el.closest('pre') && !(el.tagName === 'P' && el.closest('li')) && spoken(el));
    const id = ++run.current;
    synth.cancel();
    setState('playing');
    const say = (i: number) => {
      if (id !== run.current) return;
      unmark();
      if (i >= blocks.length) return setState('idle');
      const el = blocks[i];
      el.classList.add('speaking');
      marked.current = el;
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      const u = new SpeechSynthesisUtterance(spoken(el));
      u.rate = rate;
      const v = pickVoice();
      if (v) {
        u.voice = v;
        u.lang = v.lang;
      }
      u.onend = () => say(i + 1);
      u.onerror = () => id === run.current && setState('idle');
      synth.speak(u);
    };
    say(0);
  };

  const setSpeed = (r: number) => {
    setRate(r);
    localStorage.setItem(RATE_KEY, String(r));
  };

  return (
    <div className="read-aloud" role="group" aria-label="Read aloud">
      {state === 'idle' ? (
        <button className="btn small ghost" onClick={play} title="Read this lesson aloud with your browser's voice">
          🔊 Listen
        </button>
      ) : (
        <>
          <button
            className="btn small ghost"
            onClick={() => {
              if (state === 'playing') {
                synth.pause();
                setState('paused');
              } else {
                synth.resume();
                setState('playing');
              }
            }}
          >
            {state === 'playing' ? 'Pause' : 'Resume'}
          </button>
          <button className="btn small ghost" onClick={stop}>
            Stop
          </button>
        </>
      )}
      <label className="read-rate">
        <span className="sr-only">Reading speed</span>
        <select value={rate} onChange={(e) => setSpeed(Number(e.target.value))} disabled={state !== 'idle'} aria-label="Reading speed">
          <option value={0.85}>0.85×</option>
          <option value={1}>1×</option>
          <option value={1.2}>1.2×</option>
          <option value={1.4}>1.4×</option>
        </select>
      </label>
    </div>
  );
}
