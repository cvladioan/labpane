import { useEffect, useState, type FormEvent } from 'react';
import App from './App';
import { MeContext, devMe, setStorageUser, type Me } from './me';

type Status = { required: boolean; configured: boolean; authenticated: boolean; user?: Me };

/** Shows the login screen until the server says this browser is signed in. */
export function Gate() {
  const [status, setStatus] = useState<Status | null>(null);
  const [pw, setPw] = useState('');
  const [name, setName] = useState(() => localStorage.getItem('labpane:last-user') ?? '');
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
      const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name.trim(), password: pw }) });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error ?? r.statusText);
      setPw('');
      localStorage.setItem('labpane:last-user', name.trim());
      history.replaceState(null, '', location.pathname); // start at Home, not at the last account's session
      await check();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!status) return <div className="login"><p className="muted">{error || 'Loading…'}</p></div>;
  if (!status.required || status.authenticated) {
    setStorageUser((status.user ?? devMe).id);
    return (
      <MeContext.Provider value={status.user ?? devMe}>
        <App key={status.user?.id ?? 0} />
      </MeContext.Provider>
    );
  }
  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <span>Labpane</span>
        </div>
        {status.configured ? (
          <>
            <label htmlFor="user">Username</label>
            <input id="user" autoFocus={!name} autoComplete="username" autoCapitalize="none" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} />
            <label htmlFor="pw">Password</label>
            <input id="pw" type="password" autoFocus={!!name} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <button className="btn primary" disabled={busy || !pw || !name.trim()}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </>
        ) : (
          <p>
            No account exists yet. On the server run <code>docker exec -it labpane labpane-passwd</code> to create the owner account, then reload this page.
          </p>
        )}
        {error && <p className="login-error">{error}</p>}
      </form>
    </div>
  );
}
