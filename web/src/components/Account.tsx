import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useMe, type Me } from '../me';
import { useDismiss } from '../useDismiss';

type Panel = null | 'menu' | 'account' | 'users';

/** Header button with the signed-in account: your name and password, account management for admins, sign out. */
export function AccountButton() {
  const me = useMe();
  const [panel, setPanel] = useState<Panel>(null);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(panel === 'menu', () => setPanel(null), ref);
  return (
    <div className="account" ref={ref}>
      <button className="btn small ghost" onClick={() => setPanel(panel ? null : 'menu')} aria-haspopup="menu" aria-expanded={panel === 'menu'} title={`Signed in as ${me.username}`}>
        <span className="account-avatar" aria-hidden>{me.displayName.slice(0, 1).toUpperCase()}</span>
        {me.displayName}
      </button>
      {panel === 'menu' && (
        <div className="account-menu" role="menu">
          <div className="account-who">
            Signed in as <b>{me.username}</b>
            {me.role === 'admin' && <span className="pill">admin</span>}
          </div>
          <button role="menuitem" onClick={() => setPanel('account')}>Your account</button>
          {me.role === 'admin' && <button role="menuitem" onClick={() => setPanel('users')}>Manage accounts</button>}
          <button role="menuitem" onClick={() => api.logout()}>Sign out</button>
        </div>
      )}
      {panel === 'account' && <AccountDialog onClose={() => setPanel(null)} />}
      {panel === 'users' && <UsersDialog onClose={() => setPanel(null)} />}
    </div>
  );
}

function Dialog(props: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [props]);
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`dialog ${props.wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={props.title}>
        <div className="dialog-head">
          <h3>{props.title}</h3>
          <button className="icon-btn" onClick={props.onClose} aria-label="Close">×</button>
        </div>
        {props.children}
      </div>
    </div>
  );
}

function AccountDialog({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const [name, setName] = useState(me.displayName);
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent, body: Parameters<typeof api.updateAccount>[0], done: string) => {
    e.preventDefault();
    setBusy(true);
    setMsg(undefined);
    try {
      await api.updateAccount(body);
      setMsg({ ok: true, text: done });
      setCur('');
      setPw('');
      setPw2('');
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title="Your account" onClose={onClose}>
      <form className="form-grid" onSubmit={(e) => save(e, { displayName: name }, 'Name saved. It shows after a reload.')}>
        <label htmlFor="acc-name">Display name</label>
        <div className="row">
          <input id="acc-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <button className="btn" disabled={busy || !name.trim() || name === me.displayName}>Save</button>
        </div>
      </form>
      <form className="form-grid" onSubmit={(e) => save(e, { currentPassword: cur, newPassword: pw }, 'Password changed. Other browsers signed in as you are signed out.')}>
        <h4>Change password</h4>
        <label htmlFor="acc-cur">Current password</label>
        <input id="acc-cur" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
        <label htmlFor="acc-new">New password (10+ characters)</label>
        <input id="acc-new" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        <label htmlFor="acc-new2">Repeat it</label>
        <input id="acc-new2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
        {pw2 && pw !== pw2 && <p className="form-msg bad">The two entries differ.</p>}
        <button className="btn primary" disabled={busy || !cur || pw.length < 10 || pw !== pw2}>Change password</button>
      </form>
      {!me.tutor && <p className="muted small">The AI tutor is only on the owner's account. Reading, practice, flashcards, drills, labs and mock exams are all yours.</p>}
      {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'bad'}`}>{msg.text}</p>}
    </Dialog>
  );
}

type UserRow = Me & { createdAt: string; lastLogin?: string };

function UsersDialog({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [form, setForm] = useState({ username: '', displayName: '', password: '', role: 'user' as 'admin' | 'user' });
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState<{ id: number; pw: string } | null>(null);
  const load = () => api.adminUsers().then((r) => setUsers(r.users), (e) => setMsg({ ok: false, text: e.message }));
  useEffect(() => {
    load();
  }, []);
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMsg(undefined);
    try {
      await fn();
      setMsg({ ok: true, text: done });
      await load();
      return true;
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const create = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await act(() => api.adminCreateUser({ ...form, displayName: form.displayName || undefined }), `Account ${form.username} created. Give them the username and password; they can change the password after signing in.`);
    if (ok) setForm({ username: '', displayName: '', password: '', role: 'user' });
  };
  return (
    <Dialog title="Manage accounts" onClose={onClose} wide>
      <p className="muted small">
        Each account has its own progress, sessions, flashcards, drills, labs and exams. Only the owner account has the AI tutor, because it runs on the owner's Claude subscription.
      </p>
      <table className="users-table">
        <thead>
          <tr>
            <th>Username</th>
            <th>Name</th>
            <th>Role</th>
            <th>Last sign-in</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td className="mono">{u.username}</td>
              <td>{u.displayName}</td>
              <td>
                {u.owner ? (
                  <span className="pill">owner · admin</span>
                ) : (
                  <select
                    value={u.role}
                    disabled={busy || u.id === me.id}
                    onChange={(e) => act(() => api.adminUpdateUser(u.id, { role: e.target.value as 'admin' | 'user' }), `${u.username} is now ${e.target.value === 'admin' ? 'an admin' : 'a learner'}.`)}
                  >
                    <option value="user">learner</option>
                    <option value="admin">admin</option>
                  </select>
                )}
              </td>
              <td className="muted small">{u.lastLogin ? new Date(u.lastLogin.replace(' ', 'T') + 'Z').toLocaleString() : 'never'}</td>
              <td>
                <div className="users-actions">
                {reset?.id === u.id ? (
                  <form
                    className="row"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (await act(() => api.adminUpdateUser(u.id, { password: reset.pw }), `New password set for ${u.username}. They are signed out everywhere.`)) setReset(null);
                    }}
                  >
                    <input type="password" autoComplete="new-password" placeholder="New password" value={reset.pw} onChange={(e) => setReset({ id: u.id, pw: e.target.value })} autoFocus />
                    <button className="btn small" disabled={busy || reset.pw.length < 10}>Set</button>
                    <button type="button" className="btn small ghost" onClick={() => setReset(null)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <button className="btn small ghost" disabled={busy} onClick={() => setReset({ id: u.id, pw: '' })}>Reset password</button>
                    {!u.owner && u.id !== me.id && (
                      <button
                        className="btn small ghost danger"
                        disabled={busy}
                        onClick={() => window.confirm(`Delete ${u.username} and all their study progress? This cannot be undone.`) && act(() => api.adminDeleteUser(u.id), `${u.username} deleted.`)}
                      >
                        Delete
                      </button>
                    )}
                  </>
                )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="form-grid new-user" onSubmit={create}>
        <h4>New account</h4>
        <div className="row">
          <input aria-label="Username" placeholder="Username" autoCapitalize="none" spellCheck={false} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
          <input aria-label="Display name" placeholder="Name (optional)" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
        </div>
        <div className="row">
          <input aria-label="Password" type="password" autoComplete="new-password" placeholder="Password (10+ characters)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <select aria-label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as 'admin' | 'user' })}>
            <option value="user">learner</option>
            <option value="admin">admin (can manage accounts)</option>
          </select>
          <button className="btn primary" disabled={busy || !form.username.trim() || form.password.length < 10}>Create</button>
        </div>
      </form>
      {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'bad'}`}>{msg.text}</p>}
    </Dialog>
  );
}
