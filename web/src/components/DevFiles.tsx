import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';

// Files on the lab's automation host: a small editor for playbooks, inventories and Python scripts.
// Python runs in the browser (Pyodide in a worker); its requests / netmiko calls reach the lab from this host.

type File = { name: string; content: string };
type Out = { kind: 'out' | 'err' | 'status'; text: string };

let worker: Worker | null = null;
const getWorker = () => (worker ??= new Worker('/pyworker.js'));

export function DevFiles({ lab, node }: { lab: string; node: string }) {
  const [files, setFiles] = useState<File[] | null>(null);
  const [open, setOpen] = useState<string>('');
  const [text, setText] = useState('');
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const [out, setOut] = useState<Out[]>([]);
  const [running, setRunning] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const outRef = useRef<HTMLPreElement>(null);

  const load = useCallback(
    (select?: string) =>
      api.devFiles(lab, node).then(
        (r) => {
          setFiles(r.files);
          const name = select ?? (open || r.files.find((f) => f.name.endsWith('.yml'))?.name || r.files[0]?.name || '');
          const f = r.files.find((x) => x.name === name);
          if (f && (select !== undefined || !open)) {
            setOpen(f.name);
            setText(f.content);
            setDirty(false);
          }
        },
        (e) => setError(String(e.message ?? e)),
      ),
    [lab, node, open],
  );
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lab, node]);
  useEffect(() => {
    if (outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight;
  }, [out]);

  const save = async () => {
    if (!open) return;
    setError(null);
    try {
      const r = await api.devSave(lab, node, open, text);
      setFiles(r.files);
      setDirty(false);
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };
  const pick = (name: string) => {
    if (dirty && !window.confirm(`Discard your unsaved changes to ${open}?`)) return;
    const f = files?.find((x) => x.name === name);
    setOpen(name);
    setText(f?.content ?? '');
    setDirty(false);
  };
  const create = async (name: string) => {
    const n = name.trim();
    if (!n) return setNewName(null);
    if (files?.some((f) => f.name === n)) return pick(n);
    try {
      const r = await api.devSave(lab, node, n, n.endsWith('.py') ? '# Python: press Run to execute it\n' : n.endsWith('.yml') || n.endsWith('.yaml') ? '---\n' : '');
      setFiles(r.files);
      setNewName(null);
      setOpen(n);
      setText(r.files.find((f) => f.name === n)?.content ?? '');
      setDirty(false);
    } catch (e: any) {
      setError(String(e.message ?? e));
    }
  };
  const remove = async () => {
    if (!open || !window.confirm(`Delete ${open}?`)) return;
    const r = await api.devSave(lab, node, open, null);
    setFiles(r.files);
    setOpen(r.files[0]?.name ?? '');
    setText(r.files[0]?.content ?? '');
    setDirty(false);
  };

  const run = async () => {
    await save();
    setOut([{ kind: 'status', text: `$ python3 ${open}` }]);
    setRunning(true);
    const w = getWorker();
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'out' || m.type === 'err') setOut((o) => [...o, { kind: m.type, text: m.text }]);
      else if (m.type === 'status') setOut((o) => [...o.filter((x) => !(x.kind === 'status' && x.text.startsWith('Starting'))), { kind: 'status', text: m.text }]);
      else if (m.type === 'done') {
        setRunning(false);
        setOut((o) => [...o.filter((x) => !(x.kind === 'status' && /^(Running|Starting)/.test(x.text))), ...(m.ok ? [] : [{ kind: 'err' as const, text: m.error }])]);
      }
    };
    w.onerror = (e) => {
      setRunning(false);
      setOut((o) => [...o, { kind: 'err', text: `Python could not start: ${e.message || 'the runtime failed to load'}` }]);
    };
    w.postMessage({ type: 'run', code: text, file: open, lab, node });
  };
  const stop = () => {
    worker?.terminate();
    worker = null;
    setRunning(false);
    setOut((o) => [...o, { kind: 'err', text: 'Stopped.' }]);
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save();
    } else if (e.key === 'Tab' && !e.shiftKey) {
      // Indent with spaces: YAML forbids tabs, Python prefers spaces.
      e.preventDefault();
      const el = e.currentTarget;
      const { selectionStart: a, selectionEnd: b } = el;
      const indent = open.endsWith('.py') ? '    ' : '  ';
      const next = text.slice(0, a) + indent + text.slice(b);
      setText(next);
      setDirty(true);
      requestAnimationFrame(() => el.setSelectionRange(a + indent.length, a + indent.length));
    }
  };

  if (!files) return <div className="dev-files"><p className="muted">{error ?? 'Loading files…'}</p></div>;
  const isPy = open.endsWith('.py');
  const isYml = /\.ya?ml$/.test(open);
  return (
    <div className="dev-files">
      <div className="dev-side">
        <div className="dev-side-head">Files on {node}</div>
        <ul>
          {files.map((f) => (
            <li key={f.name}>
              <button className={f.name === open ? 'on' : ''} onClick={() => pick(f.name)}>
                {f.name}
              </button>
            </li>
          ))}
        </ul>
        {newName === null ? (
          <button className="btn small ghost" onClick={() => setNewName('')}>
            + New file
          </button>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              create(newName);
            }}
          >
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="vlans.yml or script.py" aria-label="New file name" onBlur={() => !newName && setNewName(null)} />
          </form>
        )}
      </div>
      <div className="dev-main">
        <div className="dev-bar">
          <span className="dev-name">
            {open || 'No file'}
            {dirty ? ' •' : ''}
          </span>
          {isYml && <span className="muted small">Run it in the console: ansible-playbook {open}</span>}
          <span className="dev-actions">
            {open && (
              <button className="btn small ghost" onClick={remove}>
                Delete
              </button>
            )}
            <button className="btn small" disabled={!open || !dirty} onClick={save} title="Save (Ctrl+S)">
              Save
            </button>
            {isPy &&
              (running ? (
                <button className="btn small" onClick={stop}>
                  ■ Stop
                </button>
              ) : (
                <button className="btn small primary" onClick={run} title="Save and run with Python (in your browser)">
                  ▶ Run
                </button>
              ))}
          </span>
        </div>
        <textarea
          ref={area}
          className="dev-editor"
          spellCheck={false}
          value={text}
          disabled={!open}
          aria-label={`Editing ${open}`}
          onChange={(e) => {
            setText(e.target.value);
            setDirty(true);
          }}
          onKeyDown={onKey}
        />
        {error && <div className="lab-error">{error}</div>}
        {isPy && out.length > 0 && (
          <pre className="dev-out" ref={outRef} aria-live="polite">
            {out.map((o, i) => (
              <span key={i} className={o.kind}>
                {o.text.endsWith('\n') ? o.text : o.text + '\n'}
              </span>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
}
