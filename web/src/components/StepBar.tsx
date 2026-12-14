import { useEffect, useState } from 'react';
import type { PaneState } from '../types';
import { useTutor, userKey } from '../me';

/** Every module goes Read → Discuss with the tutor → Practise. Read and Discuss are remembered per module in this browser. */
type Step = 'read' | 'discuss' | 'practice';
const key = (s: 'read' | 'disc', m: string) => userKey(`labpane:${s}:${m}`);
export const markRead = (m: string) => localStorage.setItem(key('read', m), '1');
const isSet = (s: 'read' | 'disc', m: string) => localStorage.getItem(key(s, m)) === '1';

export const DISCUSS_PROMPT =
  'Quiz me on this module before I practise: 3 to 5 short questions on the reading, one at a time, easy first. Correct me after each, then tell me to start the practice.';

export function StepBar(props: { pane: PaneState; at: Step; busy: boolean; onTab: (t: PaneState['activeTab']) => void; onAsk: (text: string) => void }) {
  const { pane, at, busy, onTab, onAsk } = props;
  const tutor = useTutor();
  const p = pane.practice;
  const m = p?.module ?? '';
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((x) => x + 1);
    window.addEventListener('labpane:steps', f);
    return () => window.removeEventListener('labpane:steps', f);
  }, []);
  if (!p) return null;
  const read = isSet('read', m) || at === 'practice';
  const disc = isSet('disc', m);
  const st = p.stats;
  const done = st ? Math.min(st.done, st.target) : 0;
  const discuss = () => {
    markRead(m);
    localStorage.setItem(key('disc', m), '1');
    window.dispatchEvent(new Event('labpane:steps'));
    onAsk(DISCUSS_PROMPT);
  };
  const allSteps = [
    { id: 'read' as const, n: 1, label: 'Read', state: read ? 'done' : 'todo', go: () => onTab('read'), title: 'The short lesson: about 3 minutes' },
    { id: 'discuss' as const, n: 2, label: 'Discuss with the tutor', state: disc ? 'done' : 'todo', go: discuss, title: '3 to 5 quick questions with the tutor about what you read (optional)' },
    { id: 'practice' as const, n: 3, label: `Practise ${done}/${st?.target ?? 100}`, state: st?.mastered ? 'done' : done ? 'part' : 'todo', go: () => { markRead(m); onTab('practice'); }, title: 'Fixed items from easy to hard' },
  ];
  // Without the tutor a module is Read, then Practise.
  const steps = tutor ? allSteps : allSteps.filter((s) => s.id !== 'discuss').map((s, i) => ({ ...s, n: i + 1 }));
  return (
    <ol className="stepbar" aria-label="Module steps">
      {steps.map((s, i) => (
        <li key={s.id} className={`step ${s.state} ${at === s.id ? 'cur' : ''}`}>
          <button type="button" onClick={s.go} disabled={s.id === 'discuss' && busy} title={s.title} aria-current={at === s.id ? 'step' : undefined}>
            <span className="step-n">{s.state === 'done' ? '✓' : s.n}</span>
            <span className="step-label">{s.label}</span>
          </button>
          {i < steps.length - 1 && <span className="step-sep" aria-hidden>›</span>}
        </li>
      ))}
    </ol>
  );
}
