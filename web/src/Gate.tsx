import { useEffect, useState, type FormEvent } from 'react';
import App from './App';

type Status = { required: boolean; configured: boolean; authenticated: boolean };

/** Shows the login screen until the server says this browser is signed in. */
export function Gate() {
  const [status, setStatus] = useState<Status | null>(null);
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const check = () =>
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => setError('Cannot reach Labpane.'));

  useEffect(() => {
    check();
    const onLogout = () => setStatus((s) => (s ? { ...s, authenticated: false } : s));
    window.addEventListener('labpane:unauthorized', onLogout);
    return () => window.removeEventListener('labpane:unauthorized', onLogout);
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: pw }) });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error ?? r.statusText);
      setPw('');
      await check();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!status) return <div className="login"><p className="muted">{error || 'Loading…'}</p></div>;
  if (!status.required || status.authenticated) return <App />;
  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <span>Labpane</span>
        </div>
        {status.configured ? (
          <>
            <label htmlFor="pw">Password</label>
            <input id="pw" type="password" autoFocus autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <button className="btn primary" disabled={busy || !pw}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </>
        ) : (
          <p>
            No password is set yet. On the server run <code>docker exec -it labpane labpane-passwd</code>, then reload this page.
          </p>
        )}
        {error && <p className="login-error">{error}</p>}
      </form>
    </div>
  );
}
