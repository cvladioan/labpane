import { useCallback, useEffect, useState } from 'react';
import { api, type WlcView, type WlcWlan } from '../api';

// A teaching model of a wireless LAN controller's web GUI (AireOS-style layout: MONITOR, WLANs, CONTROLLER,
// WIRELESS, SECURITY). Every Apply is sent as the controller's CLI lines, and the GUI shows them, so the
// learner sees both ways of doing the same thing and the grader checks one model.

type Page = 'monitor' | 'wlans' | 'wlan-new' | 'wlan-edit' | 'controller' | 'iface-new' | 'iface-edit' | 'wireless' | 'security' | 'radius-new';
type Result = { ran: string[]; error?: string; message?: string } | null;

const MENU: { id: Page; label: string }[] = [
  { id: 'monitor', label: 'MONITOR' },
  { id: 'wlans', label: 'WLANs' },
  { id: 'controller', label: 'CONTROLLER' },
  { id: 'wireless', label: 'WIRELESS' },
  { id: 'security', label: 'SECURITY' },
];
const section = (p: Page): Page => (p.startsWith('wlan') ? 'wlans' : p.startsWith('iface') ? 'controller' : p.startsWith('radius') ? 'security' : p);

function securityText(w: WlcWlan) {
  if (!w.wpa) return 'None';
  const pol = [w.wpa2 && 'WPA2', w.wpa3 && 'WPA3'].filter(Boolean).join('+') || 'WPA';
  const akm = [w.psk && 'PSK', w.dot1x && '802.1X', w.sae && 'SAE'].filter(Boolean).join(', ');
  return `[${pol}][Auth(${akm || 'none'})]`;
}

export function WlcGui({ lab, node }: { lab: string; node: string }) {
  const [v, setV] = useState<WlcView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [page, setPage] = useState<Page>('monitor');
  const [sel, setSel] = useState<string>(''); // WLAN id or interface name being edited
  const [result, setResult] = useState<Result>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(
    () =>
      api.wlc(lab, node).then(
        (x) => {
          setV(x);
          setErr(null);
        },
        (e) => setErr(String(e.message ?? e)),
      ),
    [lab, node],
  );
  useEffect(() => {
    refresh();
    const t = window.setInterval(refresh, 4000); // AP joins and CLI changes made in the console show up here
    return () => window.clearInterval(t);
  }, [refresh]);

  const go = (p: Page, s = '') => {
    setPage(p);
    setSel(s);
    setResult(null);
  };
  /** Send CLI lines; on success optionally move to another page. */
  const apply = async (lines: string[], then?: () => void) => {
    if (!lines.length) return setResult({ ran: [], message: 'Nothing changed.' });
    setBusy(true);
    try {
      const r = await api.wlcApply(lab, node, lines);
      setV(r.view);
      setResult({ ran: r.ran, error: r.error, message: r.message });
      if (!r.error) then?.();
    } catch (e: any) {
      setResult({ ran: [], error: String(e.message ?? e) });
    } finally {
      setBusy(false);
    }
  };

  if (err && !v) return <div className="wlc-gui"><p className="lab-error">{err}</p></div>;
  if (!v) return <div className="wlc-gui"><p className="muted">Loading the controller…</p></div>;

  return (
    <div className="wlc-gui">
      <div className="wlc-url" aria-hidden="true">
        🔒 https://{v.ip}/screens/frameset.html
      </div>
      <div className="wlc-bar">
        <span className="wlc-brand">Wireless LAN Controller</span>
        <nav aria-label="Controller menu">
          {MENU.map((m) => (
            <button key={m.id} className={section(page) === m.id ? 'on' : ''} onClick={() => go(m.id)}>
              {m.label}
            </button>
          ))}
        </nav>
        <button className="wlc-save" disabled={busy} onClick={() => apply(['save config'])} title="Write the running configuration to NVRAM (save config)">
          Save Configuration{v.unsaved ? ' *' : ''}
        </button>
      </div>
      <div className="wlc-body">
        {page === 'monitor' && <Monitor v={v} />}
        {page === 'wlans' && <Wlans v={v} onNew={() => go('wlan-new')} onEdit={(id) => go('wlan-edit', String(id))} onRemove={(id) => apply([`config wlan delete ${id}`])} busy={busy} />}
        {page === 'wlan-new' && <WlanNew v={v} busy={busy} onCancel={() => go('wlans')} onApply={(id, lines) => apply(lines, () => { setPage('wlan-edit'); setSel(String(id)); })} />}
        {page === 'wlan-edit' && v.wlans.find((w) => String(w.id) === sel) && (
          <WlanEdit key={sel} v={v} w={v.wlans.find((w) => String(w.id) === sel)!} busy={busy} onBack={() => go('wlans')} onApply={(lines) => apply(lines)} />
        )}
        {page === 'controller' && <Interfaces v={v} busy={busy} onNew={() => go('iface-new')} onEdit={(n) => go('iface-edit', n)} onRemove={(n) => apply([`config interface delete ${n}`])} />}
        {page === 'iface-new' && <IfaceNew busy={busy} onCancel={() => go('controller')} onApply={(name, lines) => apply(lines, () => { setPage('iface-edit'); setSel(name); })} />}
        {page === 'iface-edit' && v.ifaces.find((f) => f.name === sel) && (
          <IfaceEdit key={sel} f={v.ifaces.find((f) => f.name === sel)!} busy={busy} onBack={() => go('controller')} onApply={(lines) => apply(lines)} />
        )}
        {page === 'wireless' && <Aps v={v} />}
        {page === 'security' && <Radius v={v} busy={busy} onNew={() => go('radius-new')} onRemove={(i) => apply([`config radius auth delete ${i}`])} />}
        {page === 'radius-new' && <RadiusNew v={v} busy={busy} onCancel={() => go('security')} onApply={(lines) => apply(lines, () => setPage('security'))} />}
        {result && (
          <div className={`wlc-result ${result.error ? 'bad' : 'good'}`} role={result.error ? 'alert' : 'status'}>
            {result.error ? <b>Request failed: {result.error}</b> : <b>{result.message ?? 'Applied.'}</b>}
            {result.ran.length > 0 && (
              <>
                <div className="wlc-cli-head">Same as these CLI commands:</div>
                <pre>{result.ran.join('\n')}</pre>
              </>
            )}
          </div>
        )}
      </div>
      <div className="wlc-foot">Labpane teaching model of a controller GUI, not Cisco software. Changes here and in the CLI are the same configuration.</div>
    </div>
  );
}

function Monitor({ v }: { v: WlcView }) {
  const joined = v.aps.filter((a) => a.joined).length;
  return (
    <>
      <h3>Summary</h3>
      <table className="wlc-table kv">
        <tbody>
          <tr><th>Controller name</th><td>{v.name}</td></tr>
          <tr><th>Management IP</th><td>{v.ip} / {v.mask}</td></tr>
          <tr><th>Management VLAN</th><td>{v.mgmtVlan ?? 'untagged'}</td></tr>
          <tr><th>Software version</th><td>{v.version}</td></tr>
          <tr><th>Access points joined</th><td>{joined}</td></tr>
          <tr><th>WLANs</th><td>{v.wlans.length} ({v.wlans.filter((w) => w.enabled).length} enabled)</td></tr>
          <tr><th>RADIUS servers</th><td>{v.radius.length}</td></tr>
        </tbody>
      </table>
    </>
  );
}

function Wlans({ v, onNew, onEdit, onRemove, busy }: { v: WlcView; onNew: () => void; onEdit: (id: number) => void; onRemove: (id: number) => void; busy: boolean }) {
  return (
    <>
      <div className="wlc-head">
        <h3>WLANs</h3>
        <button className="btn small" onClick={onNew}>Create New</button>
      </div>
      <table className="wlc-table">
        <thead>
          <tr><th>WLAN ID</th><th>Type</th><th>Profile Name</th><th>WLAN SSID</th><th>Admin Status</th><th>Security Policies</th><th /></tr>
        </thead>
        <tbody>
          {v.wlans.map((w) => (
            <tr key={w.id}>
              <td><button className="link-btn" onClick={() => onEdit(w.id)}>{w.id}</button></td>
              <td>WLAN</td>
              <td><button className="link-btn" onClick={() => onEdit(w.id)}>{w.profile}</button></td>
              <td>{w.ssid}</td>
              <td>{w.enabled ? 'Enabled' : 'Disabled'}</td>
              <td>{securityText(w)}</td>
              <td><button className="btn small ghost" disabled={busy} onClick={() => onRemove(w.id)}>Remove</button></td>
            </tr>
          ))}
          {!v.wlans.length && <tr><td colSpan={7} className="muted">No WLANs yet. Create New adds one.</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function WlanNew({ v, busy, onCancel, onApply }: { v: WlcView; busy: boolean; onCancel: () => void; onApply: (id: number, lines: string[]) => void }) {
  const free = Array.from({ length: 16 }, (_, i) => i + 1).filter((i) => !v.wlans.some((w) => w.id === i));
  const [profile, setProfile] = useState('');
  const [ssid, setSsid] = useState('');
  const [id, setId] = useState(free[0] ?? 1);
  const bad = /\s/.test(profile) || /\s/.test(ssid) ? 'Profile and SSID cannot contain spaces in this lab.' : '';
  return (
    <form
      className="wlc-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!profile || bad) return;
        onApply(id, [`config wlan create ${id} ${profile} ${ssid || profile}`]);
      }}
    >
      <h3>WLANs &gt; New</h3>
      <label>Type<select disabled><option>WLAN</option></select></label>
      <label>Profile Name<input value={profile} onChange={(e) => setProfile(e.target.value)} required maxLength={32} /></label>
      <label>SSID<input value={ssid} onChange={(e) => setSsid(e.target.value)} placeholder={profile || 'same as the profile'} maxLength={32} /></label>
      <label>ID<select value={id} onChange={(e) => setId(Number(e.target.value))}>{free.map((i) => <option key={i} value={i}>{i}</option>)}</select></label>
      {bad && <p className="lab-error">{bad}</p>}
      <div className="wlc-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>&lt; Back</button>
        <button className="btn primary" disabled={busy || !profile || !!bad}>Apply</button>
      </div>
    </form>
  );
}

function WlanEdit({ v, w, busy, onBack, onApply }: { v: WlcView; w: WlcWlan; busy: boolean; onBack: () => void; onApply: (lines: string[]) => void }) {
  const [tab, setTab] = useState<'general' | 'security' | 'aaa'>('general');
  const [d, setD] = useState(w);
  const [key, setKey] = useState('');
  const [server, setServer] = useState<string>(w.radius[0] ? String(w.radius[0]) : '');
  useEffect(() => setD((cur) => ({ ...cur, ...w, ...pick(cur, w) })), [w]); // keep edits, take fresh read-only fields
  const set = (p: Partial<WlcWlan>) => setD({ ...d, ...p });

  const lines = () => {
    const id = w.id;
    const out: string[] = [];
    const sec: string[] = [];
    if (d.iface !== w.iface) sec.push(`config wlan interface ${id} ${d.iface}`);
    if (d.wpa !== w.wpa) sec.push(`config wlan security wpa ${d.wpa ? 'enable' : 'disable'} ${id}`);
    for (const p of ['wpa2', 'wpa3'] as const) if (d[p] !== w[p]) sec.push(`config wlan security wpa ${p} ${d[p] ? 'enable' : 'disable'} ${id}`);
    for (const [k, name] of [['psk', 'psk'], ['dot1x', '802.1x'], ['sae', 'sae']] as const) if (d[k] !== w[k]) sec.push(`config wlan security wpa akm ${name} ${d[k] ? 'enable' : 'disable'} ${id}`);
    if (key) sec.push(`config wlan security wpa akm psk set-key ascii ${key} ${id}`);
    // The GUI takes an enabled WLAN down for a security change and brings it back, as the real one warns it will.
    const bounce = sec.length > 0 && w.enabled;
    if (bounce) out.push(`config wlan disable ${id}`);
    out.push(...sec);
    if (d.broadcast !== w.broadcast) out.push(`config wlan broadcast-ssid ${d.broadcast ? 'enable' : 'disable'} ${id}`);
    if (server && !w.radius.includes(Number(server))) out.push(`config wlan radius_server auth add ${id} ${server}`);
    if (d.enabled && (bounce || !w.enabled)) out.push(`config wlan enable ${id}`);
    if (!d.enabled && w.enabled && !bounce) out.push(`config wlan disable ${id}`);
    return out;
  };
  const keyBad = key && (key.length < 8 || key.length > 63 || /\s/.test(key)) ? 'The key must be 8 to 63 characters without spaces.' : '';

  return (
    <div className="wlc-form">
      <h3>WLANs &gt; Edit &apos;{w.profile}&apos;</h3>
      <div className="wlc-tabs" role="tablist">
        {(['general', 'security', 'aaa'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t === 'general' ? 'General' : t === 'security' ? 'Security' : 'AAA Servers'}
          </button>
        ))}
      </div>
      {tab === 'general' && (
        <>
          <label>Profile Name<input value={w.profile} disabled /></label>
          <label>SSID<input value={w.ssid} disabled /></label>
          <label className="check"><input type="checkbox" checked={d.enabled} onChange={(e) => set({ enabled: e.target.checked })} />Status: Enabled</label>
          <label>Interface/Interface Group
            <select value={d.iface} onChange={(e) => set({ iface: e.target.value })}>
              <option value="management">management</option>
              {v.ifaces.map((f) => <option key={f.name} value={f.name}>{f.name} (VLAN {f.vlan})</option>)}
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={d.broadcast} onChange={(e) => set({ broadcast: e.target.checked })} />Broadcast SSID</label>
        </>
      )}
      {tab === 'security' && (
        <>
          <div className="wlc-sub">Layer 2</div>
          <label>Layer 2 Security
            <select value={d.wpa ? 'wpa' : 'none'} onChange={(e) => set({ wpa: e.target.value === 'wpa' })}>
              <option value="none">None</option>
              <option value="wpa">WPA+WPA2 / WPA3</option>
            </select>
          </label>
          {d.wpa && (
            <>
              <fieldset>
                <legend>WPA Policy</legend>
                <label className="check"><input type="checkbox" checked={d.wpa2} onChange={(e) => set({ wpa2: e.target.checked })} />WPA2 Policy (AES)</label>
                <label className="check"><input type="checkbox" checked={d.wpa3} onChange={(e) => set({ wpa3: e.target.checked })} />WPA3 Policy</label>
              </fieldset>
              <fieldset>
                <legend>Authentication Key Management</legend>
                <label className="check"><input type="checkbox" checked={d.dot1x} onChange={(e) => set({ dot1x: e.target.checked })} />802.1X</label>
                <label className="check"><input type="checkbox" checked={d.psk} onChange={(e) => set({ psk: e.target.checked })} />PSK</label>
                <label className="check"><input type="checkbox" checked={d.sae} onChange={(e) => set({ sae: e.target.checked })} />SAE</label>
              </fieldset>
              {d.psk && (
                <label>PSK Format: ASCII
                  <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={w.hasKey ? 'a key is set (type to change it)' : '8 to 63 characters'} autoComplete="off" />
                </label>
              )}
              {keyBad && <p className="lab-error">{keyBad}</p>}
            </>
          )}
        </>
      )}
      {tab === 'aaa' && (
        <>
          <p className="muted small">802.1X sends clients to these RADIUS servers. Add servers under SECURITY &gt; RADIUS first.</p>
          <label>Authentication Server 1
            <select value={server} onChange={(e) => setServer(e.target.value)}>
              <option value="">None (global servers)</option>
              {v.radius.map((r) => <option key={r.index} value={r.index}>IP:{r.ip}, Port:{r.port}</option>)}
            </select>
          </label>
          {w.radius.length > 0 && <p className="muted small">In use: {w.radius.map((i) => v.radius.find((r) => r.index === i)?.ip ?? `server ${i}`).join(', ')}</p>}
        </>
      )}
      <div className="wlc-actions">
        <button className="btn ghost" onClick={onBack}>&lt; Back</button>
        <button className="btn primary" disabled={busy || !!keyBad} onClick={() => { onApply(lines()); setKey(''); }}>Apply</button>
      </div>
    </div>
  );
}
/** Fields the learner is editing survive a refresh (the GUI polls the controller). */
function pick(cur: WlcWlan, fresh: WlcWlan) {
  return cur.id === fresh.id ? { enabled: cur.enabled, iface: cur.iface, broadcast: cur.broadcast, wpa: cur.wpa, wpa2: cur.wpa2, wpa3: cur.wpa3, psk: cur.psk, dot1x: cur.dot1x, sae: cur.sae } : {};
}

function Interfaces({ v, busy, onNew, onEdit, onRemove }: { v: WlcView; busy: boolean; onNew: () => void; onEdit: (n: string) => void; onRemove: (n: string) => void }) {
  return (
    <>
      <div className="wlc-head">
        <h3>Interfaces</h3>
        <button className="btn small" onClick={onNew}>New…</button>
      </div>
      <table className="wlc-table">
        <thead><tr><th>Interface Name</th><th>VLAN Identifier</th><th>IP Address</th><th>Interface Type</th><th /></tr></thead>
        <tbody>
          <tr><td>management</td><td>{v.mgmtVlan ?? 'untagged'}</td><td>{v.ip}</td><td>Static</td><td /></tr>
          {v.ifaces.map((f) => (
            <tr key={f.name}>
              <td><button className="link-btn" onClick={() => onEdit(f.name)}>{f.name}</button></td>
              <td>{f.vlan}</td>
              <td>{f.ip ?? '0.0.0.0'}</td>
              <td>Dynamic</td>
              <td><button className="btn small ghost" disabled={busy} onClick={() => onRemove(f.name)}>Remove</button></td>
            </tr>
          ))}
          <tr><td>virtual</td><td>N/A</td><td>192.0.2.1</td><td>Static</td><td /></tr>
        </tbody>
      </table>
    </>
  );
}

function IfaceNew({ busy, onCancel, onApply }: { busy: boolean; onCancel: () => void; onApply: (name: string, lines: string[]) => void }) {
  const [name, setName] = useState('');
  const [vlan, setVlan] = useState('');
  const ok = /^[\w-]{1,32}$/.test(name) && /^\d+$/.test(vlan) && +vlan >= 1 && +vlan <= 4094;
  return (
    <form className="wlc-form" onSubmit={(e) => { e.preventDefault(); if (ok) onApply(name, [`config interface create ${name} ${vlan}`]); }}>
      <h3>Interfaces &gt; New</h3>
      <label>Interface Name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
      <label>VLAN Id<input value={vlan} onChange={(e) => setVlan(e.target.value)} inputMode="numeric" required /></label>
      <div className="wlc-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>&lt; Back</button>
        <button className="btn primary" disabled={busy || !ok}>Apply</button>
      </div>
    </form>
  );
}

const ipOk = (s: string) => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(s) && s.split('.').every((x) => +x <= 255);

function IfaceEdit({ f, busy, onBack, onApply }: { f: WlcView['ifaces'][number]; busy: boolean; onBack: () => void; onApply: (lines: string[]) => void }) {
  const [ip, setIp] = useState(f.ip ?? '');
  const [mask, setMask] = useState(f.mask ?? '255.255.255.0');
  const [gw, setGw] = useState(f.gw ?? '');
  const ok = ipOk(ip) && ipOk(mask) && ipOk(gw);
  return (
    <form className="wlc-form" onSubmit={(e) => { e.preventDefault(); if (ok) onApply([`config interface address dynamic-interface ${f.name} ${ip} ${mask} ${gw}`]); }}>
      <h3>Interfaces &gt; Edit &apos;{f.name}&apos;</h3>
      <label>VLAN Identifier<input value={f.vlan} disabled /></label>
      <label>IP Address<input value={ip} onChange={(e) => setIp(e.target.value)} /></label>
      <label>Netmask<input value={mask} onChange={(e) => setMask(e.target.value)} /></label>
      <label>Gateway<input value={gw} onChange={(e) => setGw(e.target.value)} /></label>
      <div className="wlc-actions">
        <button type="button" className="btn ghost" onClick={onBack}>&lt; Back</button>
        <button className="btn primary" disabled={busy || !ok}>Apply</button>
      </div>
    </form>
  );
}

function Aps({ v }: { v: WlcView }) {
  const joined = v.aps.filter((a) => a.joined);
  return (
    <>
      <h3>All APs</h3>
      <p className="muted small">Number of APs: {joined.length}. An AP shows here once it can reach the controller&apos;s management address over CAPWAP.</p>
      <table className="wlc-table">
        <thead><tr><th>AP Name</th><th>IP Address</th><th>AP Model</th><th>Ethernet MAC</th><th>Operational Status</th></tr></thead>
        <tbody>
          {joined.map((a) => (
            <tr key={a.name}><td>{a.name}</td><td>{a.ip}</td><td>AIR-AP2802I-E-K9</td><td>{a.mac}</td><td>REG</td></tr>
          ))}
          {!joined.length && <tr><td colSpan={5} className="muted">No access point has joined.</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function Radius({ v, busy, onNew, onRemove }: { v: WlcView; busy: boolean; onNew: () => void; onRemove: (i: number) => void }) {
  return (
    <>
      <div className="wlc-head">
        <h3>AAA &gt; RADIUS &gt; Authentication Servers</h3>
        <button className="btn small" onClick={onNew}>New…</button>
      </div>
      <table className="wlc-table">
        <thead><tr><th>Server Index</th><th>Server Address</th><th>Port</th><th>Admin Status</th><th /></tr></thead>
        <tbody>
          {v.radius.map((r) => (
            <tr key={r.index}><td>{r.index}</td><td>{r.ip}</td><td>{r.port}</td><td>Enabled</td><td><button className="btn small ghost" disabled={busy} onClick={() => onRemove(r.index)}>Remove</button></td></tr>
          ))}
          {!v.radius.length && <tr><td colSpan={5} className="muted">No RADIUS servers.</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function RadiusNew({ v, busy, onCancel, onApply }: { v: WlcView; busy: boolean; onCancel: () => void; onApply: (lines: string[]) => void }) {
  const free = Array.from({ length: 8 }, (_, i) => i + 1).filter((i) => !v.radius.some((r) => r.index === i));
  const [idx, setIdx] = useState(free[0] ?? 1);
  const [ip, setIp] = useState('');
  const [secret, setSecret] = useState('');
  const [port, setPort] = useState('1812');
  const ok = ipOk(ip) && !!secret && !/\s/.test(secret) && /^\d+$/.test(port);
  return (
    <form className="wlc-form" onSubmit={(e) => { e.preventDefault(); if (ok) onApply([`config radius auth add ${idx} ${ip} ${port} ascii ${secret}`]); }}>
      <h3>RADIUS Authentication Servers &gt; New</h3>
      <label>Server Index (Priority)<select value={idx} onChange={(e) => setIdx(Number(e.target.value))}>{free.map((i) => <option key={i} value={i}>{i}</option>)}</select></label>
      <label>Server IP Address<input value={ip} onChange={(e) => setIp(e.target.value)} /></label>
      <label>Shared Secret Format: ASCII<input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" /></label>
      <label>Port Number<input value={port} onChange={(e) => setPort(e.target.value)} inputMode="numeric" /></label>
      <div className="wlc-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>&lt; Back</button>
        <button className="btn primary" disabled={busy || !ok}>Apply</button>
      </div>
    </form>
  );
}
