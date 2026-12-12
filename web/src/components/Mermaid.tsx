import { useEffect, useId, useRef, useState } from 'react';
import mermaid from 'mermaid';

const setup = () =>
  mermaid.initialize({
    startOnLoad: false,
    theme: document.documentElement.dataset.theme === 'light' ? 'default' : 'dark',
    securityLevel: 'strict',
    fontFamily: 'Inter, system-ui, sans-serif',
    themeVariables:
      document.documentElement.dataset.theme === 'light'
        ? {
            background: 'transparent',
            primaryColor: '#e2f1fb',
            primaryBorderColor: '#0369a1',
            lineColor: '#475569',
            fontSize: '15px',
          }
        : {
            background: 'transparent',
            primaryColor: '#1e293b',
            primaryBorderColor: '#38bdf8',
            lineColor: '#94a3b8',
            fontSize: '15px',
          },
    sequence: {
      messageFontSize: 15,
      actorFontSize: 15,
      noteFontSize: 14,
      useMaxWidth: false,
      wrap: true,
    },
  });
setup();

/** Renders mermaid. For sequence diagrams, `messageHops[i]` (1-based, 0 = none) makes arrow i clickable. */
export function Mermaid({ source, messageHops, onMessage }: { source: string; messageHops?: number[]; onMessage?: (hop: number) => void }) {
  const id = 'm' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const box = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme);
  useEffect(() => {
    const on = () => setTheme(document.documentElement.dataset.theme);
    window.addEventListener('labpane:theme', on);
    return () => window.removeEventListener('labpane:theme', on);
  }, []);
  useEffect(() => {
    let alive = true;
    setup();
    mermaid
      .render(id, source)
      .then((r) => {
        if (alive) {
          setSvg(r.svg);
          setError('');
        }
      })
      .catch((e) => {
        if (alive) {
          setError(String(e?.message ?? e));
          setSvg('');
        }
      });
    return () => {
      alive = false;
    };
  }, [id, source, theme]);

  useEffect(() => {
    if (!svg || !messageHops?.length || !onMessage || !box.current) return;
    const texts = [...box.current.querySelectorAll<SVGTextElement>('text.messageText')];
    const cleanups: (() => void)[] = [];
    texts.forEach((t, i) => {
      const hop = messageHops[i];
      if (!hop) return;
      t.classList.add('msg-link');
      const fn = () => onMessage(hop - 1);
      t.addEventListener('click', fn);
      cleanups.push(() => t.removeEventListener('click', fn));
    });
    return () => cleanups.forEach((c) => c());
  }, [svg, messageHops, onMessage]);

  if (error)
    return (
      <div className="mermaid-error">
        <p>This diagram has a syntax error, so here is its source:</p>
        <pre>{source}</pre>
      </div>
    );
  return <div ref={box} className="mermaid" dangerouslySetInnerHTML={{ __html: svg }} />;
}
