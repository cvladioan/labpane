import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { DISCUSS_PROMPT } from './StepBar';
import { BOARD_PROMPT } from './BoardView';
import { REVIEW_PROMPT, STARTERS } from '../prompts';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ChatMessage } from '../types';

export interface Activity {
  name: string;
  summary: string;
}

const toolLabel: Record<string, string> = {
  show_topology: 'Opened topology',
  edit_topology: 'Changed topology',
  highlight: 'Highlighted',
  trace_packet: 'Packet walk',
  show_diagram: 'Diagram',
  ask_question: 'Question pinned',
  set_plan: 'Plan',
  record_understanding: 'Noted progress',
  whiteboard: 'Whiteboard',
  classmate_says: 'Sam',
};

/** Buttons send long instructions to the tutor; the chat shows them as a short label (the full text on hover). */
const CANNED: [string | RegExp, string][] = [
  [DISCUSS_PROMPT, 'Quiz me on this module'],
  [BOARD_PROMPT, 'Walk me through it on the whiteboard'],
  [REVIEW_PROMPT, 'Start my spaced review'],
  [/^I stepped through the whiteboard\./, 'Check that I got the whiteboard'],
  [/^I did not get step (\d+) of the whiteboard/, 'Explain that whiteboard step another way'],
  ...STARTERS.map((x) => [x.text, x.label] as [string, string]),
];
const cannedLabel = (t: string) => CANNED.find(([k]) => (typeof k === 'string' ? k === t : k.test(t)))?.[1];

/** "Thinking" bubble with elapsed seconds: the real tutor takes 15-30 s, so say so instead of a bare spinner. */
function Thinking() {
  const [s, setS] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setS((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="thinking">
      <div className="typing"><span /><span /><span /></div>
      <span className="muted small">
        The tutor is thinking{s >= 3 ? ` · ${s}s` : ''}
        {s >= 8 ? ' · replies usually take 15 to 30 seconds' : ''}
      </span>
    </div>
  );
}

const SAM_TAG: Record<string, string> = { mistake: 'Is Sam right?', question: 'Sam asks', idea: 'Sam suggests' };

export function Chat(props: {
  messages: ChatMessage[];
  streaming: string;
  activity: Activity[];
  running: boolean;
  error?: string;
  draft: string;
  setDraft: (s: string) => void;
  onSend: () => void;
  onStop: () => void;
  welcome?: { title: string; text: string; objectives?: string[]; starters: string[] };
}) {
  const { messages, streaming, activity, running, error, draft, setDraft, onSend, onStop, welcome } = props;
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, streaming, activity.length]);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 220) + 'px';
  }, [draft]);
  useEffect(() => {
    if (/(My reasoning: |because )$/.test(draft)) input.current?.focus();
  }, [draft]);

  // Screen readers hear each finished reply once, not every streamed word.
  const [announce, setAnnounce] = useState('');
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) {
      const last = [...messages].reverse().find((m) => m.role === 'assistant' || m.role === 'classmate');
      if (last) setAnnounce(`${last.role === 'classmate' ? 'Sam' : 'Tutor'}: ${last.text.replace(/[#*`_>|]/g, ' ').slice(0, 600)}`);
    }
    if (!wasRunning.current && running) setAnnounce('The tutor is thinking.');
    wasRunning.current = running;
  }, [running, messages]);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!running && draft.trim()) onSend();
    }
  };

  return (
    <div className="chat" role="region" aria-label="Chat with the tutor">
      <div className="sr-only" aria-live="polite">
        {announce}
      </div>
      <div className="messages" role="log" aria-live="off" aria-label="Conversation">
        {messages.length === 0 && !running && (
          <div className="welcome">
            <h2>{welcome?.title ?? 'What do you want to understand today?'}</h2>
            <p className="muted">{welcome?.text ?? 'The tutor probes what you know, plans a short lesson, then teaches with the pane on the right. Try:'}</p>
            {welcome?.objectives && (
              <ul className="objectives">
                {welcome.objectives.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            )}
            {(welcome?.starters ?? [
              'Walk me through PC1 pinging PC3 with empty MAC tables and ARP caches. I want to predict every frame.',
              'Teach me how R1 routes a packet to 192.168.20.50 and what changes in the headers at each hop.',
              'Give me a broken scenario on the reference lab. I find the fault by walking the packet.',
            ]).map((s) => (
              <button key={s} className="starter" onClick={() => setDraft(s)}>{s}</button>
            ))}
          </div>
        )}
        {messages.map((m) => (
          m.role === 'user' ? (
            <div key={m.id} className="msg user plain">
              {/^\[practice(-help)? [^\]]+\] /.test(m.text) ? (
                <>
                  <span className="msg-tag">{m.text.startsWith('[practice-help') ? 'About a practice item' : 'Practice answer'}</span>
                  {m.text.replace(/^\[practice(-help)? [^\]]+\] /, '')}
                </>
              ) : cannedLabel(m.text) ? (
                <span className="msg-chip" title={m.text}>
                  {cannedLabel(m.text)}
                </span>
              ) : (
                m.text
              )}
            </div>
          ) : m.role === 'classmate' ? (
            <div key={m.id} className="msg classmate">
              <span className="sam-avatar" aria-hidden>S</span>
              <div>
                <div className="sam-name">Sam <span className="muted">· classmate{SAM_TAG[(m.meta as any)?.kind] ? ` · ${SAM_TAG[(m.meta as any).kind]}` : ''}</span></div>
                <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{m.text}</ReactMarkdown></div>
              </div>
            </div>
          ) : (
            <div key={m.id} className={`msg ${m.role}`}>
              <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{m.text}</ReactMarkdown></div>
              {m.meta && m.role === 'assistant' && <div className="msg-meta">{metaText(m.meta)}</div>}
            </div>
          )
        ))}
        {running && (
          <div className="msg assistant live">
            {activity.length > 0 && (
              <div className="activity">
                {activity.map((a, i) => (
                  <span key={i} className="act" title={a.summary}>{toolLabel[a.name] ?? a.name}: {a.summary}</span>
                ))}
              </div>
            )}
            {streaming ? (
              <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{streaming}</ReactMarkdown></div>
            ) : (
              <Thinking />
            )}
          </div>
        )}
        {error && <div className="msg error">{error}</div>}
        <div ref={end} />
      </div>
      <div className="composer">
        <textarea
          ref={input}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          placeholder="Think out loud. Enter to send, Shift+Enter for a new line"
          rows={2}
        />
        {running ? (
          <button className="btn" onClick={onStop}>Stop</button>
        ) : (
          <button className="btn primary" onClick={onSend} disabled={!draft.trim()}>Send</button>
        )}
      </div>
    </div>
  );
}

const k = (n?: number) => (n == null ? '' : n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));
function metaText(m: NonNullable<ChatMessage['meta']>) {
  const parts = [`${m.seconds}s`];
  if (m.inputTokens != null) {
    const cached = m.cacheReadTokens && m.inputTokens ? Math.round((m.cacheReadTokens / m.inputTokens) * 100) : 0;
    parts.push(`${k(m.inputTokens)} in${cached ? ` (${cached}% cached)` : ''} / ${k(m.outputTokens)} out tokens`);
  }
  return parts.join(' · ');
}
