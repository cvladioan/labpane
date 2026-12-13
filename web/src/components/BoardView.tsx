import { useCallback, useEffect, useRef, useState } from 'react';
import type { Board, BoardColor, BoardShape, PaneState } from '../types';
import { pickVoice } from '../display';

export const BOARD_PROMPT =
  "Walk me through this module's reading on the whiteboard, step by step. Then check I got the main idea with one question.";

const INK: Record<BoardColor, string> = {
  ink: '#1f2937',
  blue: '#2563eb',
  green: '#15803d',
  red: '#dc2626',
  orange: '#ea580c',
  purple: '#7c3aed',
};
const ink = (c?: BoardColor) => INK[c ?? 'ink'] ?? INK.ink;

/** Visible steps: from the last step that clears the board up to the current one. */
function visibleSteps(board: Board, at: number) {
  let from = 0;
  for (let i = 0; i <= at; i++) if (board.steps[i]?.clear) from = i;
  const out: number[] = [];
  for (let i = from; i <= at; i++) out.push(i);
  return out;
}

const VOICE_KEY = 'labpane:board-voice';

/** The tutor's whiteboard lesson: shapes appear step by step, each with a narration. */
export function BoardView(props: { pane: PaneState; busy: boolean; onAsk: (text: string) => void }) {
  const { pane, busy, onAsk } = props;
  const board = pane.board;
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [voice, setVoice] = useState(() => localStorage.getItem(VOICE_KEY) === '1');
  const timer = useRef<number | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const n = board?.steps.length ?? 0;

  useEffect(() => {
    setAt(0);
    setPlaying(false);
  }, [board?.id]);

  const go = useCallback((i: number) => setAt(Math.max(0, Math.min(n - 1, i))), [n]);

  // Narration and auto-play.
  useEffect(() => {
    window.clearTimeout(timer.current);
    if (!board) return;
    const say = board.steps[at]?.say ?? '';
    const next = () => {
      if (at < n - 1) setAt(at + 1);
      else setPlaying(false);
    };
    const synth = 'speechSynthesis' in window ? window.speechSynthesis : undefined;
    synth?.cancel();
    if (voice && synth) {
      const u = new SpeechSynthesisUtterance(say);
      u.rate = 1.02;
      const v = pickVoice();
      if (v) u.voice = v;
      if (playing) u.onend = () => (timer.current = window.setTimeout(next, 700));
      synth.speak(u);
    } else if (playing) {
      const ms = Math.max(2800, say.split(/\s+/).length * 380 + 1200);
      timer.current = window.setTimeout(next, ms);
    }
    return () => window.clearTimeout(timer.current);
  }, [board, at, playing, voice, n]);

  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  if (!board) {
    return (
      <div className="board-empty">
        <h3>Whiteboard</h3>
        <p className="muted">The tutor draws a lesson here step by step, with a short explanation for each step. You go at your own pace.</p>
        {pane.practice?.reading && (
          <button className="btn primary" disabled={busy} onClick={() => onAsk(BOARD_PROMPT)}>
            Walk me through this module on the whiteboard
          </button>
        )}
      </div>
    );
  }

  const steps = visibleSteps(board, at);
  const step = board.steps[at];
  const last = at === n - 1;
  const toggleVoice = () => {
    const v = !voice;
    setVoice(v);
    localStorage.setItem(VOICE_KEY, v ? '1' : '0');
    if (!v) window.speechSynthesis?.cancel();
  };

  return (
    <div
      className="board"
      ref={root}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(at + 1);
        else if (e.key === 'ArrowLeft') go(at - 1);
        else if (e.key === ' ') {
          e.preventDefault();
          setPlaying((p) => !p);
        }
      }}
    >
      <div className="board-head">
        <h3>{board.title}</h3>
        <span className="muted">
          Step {at + 1} of {n}
        </span>
      </div>
      <div className="board-surface">
        <svg viewBox="0 0 1000 600" role="img" aria-label={board.title}>
          <defs>
            {(Object.keys(INK) as BoardColor[]).map((c) => (
              <marker key={c} id={`bd-arrow-${c}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0 L10 5 L0 10 z" fill={INK[c]} />
              </marker>
            ))}
          </defs>
          {/* marker highlights sit under the ink */}
          {steps.map((si) => (
            <g key={`h${board.id}-${si}`} className={si === at ? 'bd-new' : ''}>
              {board.steps[si].draw.map((s, i) =>
                s.kind === 'highlight' ? (
                  <rect key={i} className="bd-fade" style={{ animationDelay: `${i * 0.22}s` }} x={s.x} y={s.y} width={s.w} height={s.h} rx={6} fill="#fde047" fillOpacity={0.55} />
                ) : null,
              )}
            </g>
          ))}
          {steps.map((si) => (
            <g key={`s${board.id}-${si}`} className={si === at ? 'bd-new' : ''}>
              {board.steps[si].draw.map((s, i) => (s.kind === 'highlight' ? null : <Shape key={i} s={s} delay={i * 0.22} />))}
            </g>
          ))}
        </svg>
      </div>
      <div className="board-caption" aria-live="polite">
        {step.say}
      </div>
      <div className="board-controls">
        <button className="btn small" onClick={() => go(at - 1)} disabled={at === 0}>
          ← Back
        </button>
        <button
          className="btn small"
          onClick={() => {
            if (last && !playing) setAt(0);
            setPlaying(!playing);
          }}
        >
          {playing ? 'Pause' : last ? 'Replay' : 'Play'}
        </button>
        <button className={`btn small ${last ? '' : 'primary'}`} onClick={() => go(at + 1)} disabled={last}>
          Next →
        </button>
        <div className="board-dots">
          {board.steps.map((_, i) => (
            <button key={i} className={`board-dot ${i === at ? 'on' : i < at ? 'seen' : ''}`} onClick={() => go(i)} aria-label={`Step ${i + 1}`} />
          ))}
        </div>
        {'speechSynthesis' in window && (
          <button className={`btn small ghost ${voice ? 'on' : ''}`} onClick={toggleVoice} title="Read each step aloud">
            {voice ? 'Voice on' : 'Voice off'}
          </button>
        )}
      </div>
      {last && (
        <div className="board-done">
          <button className="btn primary" disabled={busy} onClick={() => onAsk('I stepped through the whiteboard. Check that I got it, one question at a time.')}>
            Done: check I got it
          </button>
          <button className="btn ghost" disabled={busy} onClick={() => onAsk(`I did not get step ${at + 1} of the whiteboard. Explain it another way.`)}>
            Explain it another way
          </button>
        </div>
      )}
    </div>
  );
}

const HAND = 'Inter, "Segoe UI", system-ui, sans-serif';

function Label(props: { x: number; y: number; text?: string; color?: string; anchor?: 'start' | 'middle'; size?: number }) {
  if (!props.text) return null;
  return (
    <text x={props.x} y={props.y} fill={props.color ?? INK.ink} fontSize={props.size ?? 17} fontFamily={HAND} textAnchor={props.anchor ?? 'middle'} className="bd-label">
      {props.text}
    </text>
  );
}

function Shape({ s, delay }: { s: BoardShape; delay: number }) {
  const style = { animationDelay: `${delay}s` };
  switch (s.kind) {
    case 'text':
      return (
        <text x={s.x} y={s.y} fill={ink(s.color)} fontSize={s.size ?? 22} fontFamily={HAND} className="bd-fade" style={style}>
          {s.text}
        </text>
      );
    case 'box':
      return (
        <g>
          <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={10} fill="none" stroke={ink(s.color)} strokeWidth={2.5} pathLength={1} className="bd-draw" style={style} />
          <Label x={s.x + 12} y={s.y + 24} text={s.label} color={ink(s.color)} anchor="start" />
        </g>
      );
    case 'circle':
      return (
        <g>
          <circle cx={s.x} cy={s.y} r={s.r} fill="none" stroke={ink(s.color)} strokeWidth={2.5} pathLength={1} className="bd-draw" style={style} />
          <Label x={s.x} y={s.y + 6} text={s.label} color={ink(s.color)} />
        </g>
      );
    case 'line':
    case 'arrow': {
      const c = s.color ?? 'ink';
      const mx = (s.x1 + s.x2) / 2;
      const my = (s.y1 + s.y2) / 2;
      // put the label beside the line, on the side away from its slope
      const dx = s.x2 - s.x1;
      const dy = s.y2 - s.y1;
      const len = Math.hypot(dx, dy) || 1;
      const ox = (-dy / len) * 16;
      const oy = (dx / len) * 16;
      return (
        <g>
          <line
            x1={s.x1}
            y1={s.y1}
            x2={s.x2}
            y2={s.y2}
            stroke={ink(c)}
            strokeWidth={s.kind === 'arrow' ? 3 : 2.5}
            strokeLinecap="round"
            pathLength={1}
            className={s.dashed ? 'bd-fade' : 'bd-draw'}
            strokeDasharray={s.dashed ? '10 8' : undefined}
            markerEnd={s.kind === 'arrow' ? `url(#bd-arrow-${c})` : undefined}
            style={style}
          />
          {s.label && (
            <g className="bd-fade" style={{ animationDelay: `${delay + 0.35}s` }}>
              <Label x={mx + ox} y={my + oy + 5} text={s.label} color={ink(c)} size={15} />
            </g>
          )}
        </g>
      );
    }
    case 'node':
      return (
        <g className="bd-fade" style={style} transform={`translate(${s.x} ${s.y})`}>
          <DeviceIcon device={s.device} />
          <Label x={0} y={52} text={s.label} />
        </g>
      );
    default:
      return null;
  }
}

/** Simple marker-style device icons, centred on 0,0, about 70 wide. */
function DeviceIcon({ device }: { device: string }) {
  const st = { fill: '#fff', stroke: INK.ink, strokeWidth: 2.5 } as const;
  switch (device) {
    case 'router':
      return (
        <g>
          <ellipse cx={0} cy={0} rx={34} ry={22} {...st} fill="#dbeafe" />
          <path d="M-18 -6 L-6 -6 M-10 -11 L-5 -6 L-10 -1 M18 6 L6 6 M10 1 L5 6 L10 11 M-4 10 L-4 16 M4 -10 L4 -16" stroke={INK.blue} strokeWidth={2.5} fill="none" strokeLinecap="round" />
        </g>
      );
    case 'switch':
      return (
        <g>
          <rect x={-36} y={-18} width={72} height={36} rx={6} {...st} fill="#dcfce7" />
          <path d="M-22 -6 L18 -6 M12 -11 L18 -6 L12 -1 M22 6 L-18 6 M-12 1 L-18 6 L-12 11" stroke={INK.green} strokeWidth={2.5} fill="none" strokeLinecap="round" />
        </g>
      );
    case 'pc':
      return (
        <g>
          <rect x={-26} y={-26} width={52} height={36} rx={4} {...st} />
          <rect x={-20} y={-20} width={40} height={24} rx={2} fill="#e0f2fe" stroke="none" />
          <path d="M-8 10 L-10 20 L10 20 L8 10" {...st} fill="none" />
        </g>
      );
    case 'server':
      return (
        <g>
          <rect x={-20} y={-32} width={40} height={60} rx={4} {...st} />
          <path d="M-12 -18 L12 -18 M-12 -6 L12 -6 M-12 6 L12 6" stroke={INK.ink} strokeWidth={2} />
          <circle cx={10} cy={18} r={3} fill={INK.green} />
        </g>
      );
    case 'cloud':
      return <path d="M-30 14 Q-44 14 -40 0 Q-40 -16 -22 -14 Q-16 -30 2 -26 Q18 -34 26 -16 Q44 -14 40 2 Q42 16 26 14 Z" {...st} fill="#f1f5f9" />;
    case 'firewall':
      return (
        <g>
          <rect x={-32} y={-20} width={64} height={40} rx={3} {...st} fill="#fee2e2" />
          <path d="M-32 -7 L32 -7 M-32 7 L32 7 M-10 -20 L-10 -7 M12 -7 L12 7 M-10 7 L-10 20 M14 -20 L14 -7" stroke={INK.red} strokeWidth={2} />
        </g>
      );
    case 'ap':
      return (
        <g>
          <rect x={-22} y={0} width={44} height={16} rx={6} {...st} />
          <path d="M-12 -6 Q0 -16 12 -6 M-20 -12 Q0 -28 20 -12" fill="none" stroke={INK.purple} strokeWidth={2.5} strokeLinecap="round" />
        </g>
      );
    default:
      return <circle r={22} {...st} />;
  }
}
