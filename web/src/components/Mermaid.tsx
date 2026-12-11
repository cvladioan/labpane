import { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';

mermaid.initialize({
  startOnLoad: false,
  theme: 'dark',
  securityLevel: 'strict',
  fontFamily: 'Inter, system-ui, sans-serif',
  themeVariables: { background: 'transparent', primaryColor: '#1e293b', primaryBorderColor: '#38bdf8', lineColor: '#94a3b8' },
});

export function Mermaid({ source }: { source: string }) {
  const id = 'm' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    mermaid
      .render(id, source)
      .then((r) => alive && (setSvg(r.svg), setError('')))
      .catch((e) => alive && (setError(String(e?.message ?? e)), setSvg('')));
    return () => {
      alive = false;
    };
  }, [id, source]);
  if (error)
    return (
      <div className="mermaid-error">
        <p>This diagram has a syntax error, so here is its source:</p>
        <pre>{source}</pre>
      </div>
    );
  return <div className="mermaid" dangerouslySetInnerHTML={{ __html: svg }} />;
}
