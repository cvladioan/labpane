// Runs learners' Python in the browser (Pyodide) for the automation labs. requests and netmiko are small
// stand-ins that reach the simulated lab through the server, from the automation host the script "runs" on.
/* global importScripts, loadPyodide */
importScripts('/pyodide/pyodide.js');

let pyReady = null;
let ctx = { lab: '', node: '' };

function post(url, body) {
  const x = new XMLHttpRequest();
  x.open('POST', url, false); // synchronous: Python's requests is blocking (allowed in a worker)
  x.setRequestHeader('content-type', 'application/json');
  x.send(JSON.stringify(body));
  if (x.status === 401) return JSON.stringify({ error: 'Labpane: your login expired. Reload the page.' });
  return x.responseText || JSON.stringify({ error: `Labpane server answered ${x.status}` });
}
const base = () => `/api/labs/${encodeURIComponent(ctx.lab)}/nodes/${encodeURIComponent(ctx.node)}`;

const SHIMS = String.raw`
import sys, types, json as _json
from urllib.parse import urlencode as _urlencode
import labpane_bridge as _bridge

# ---------------- requests (the parts network scripts use) ----------------
requests = types.ModuleType("requests")
class RequestException(IOError): pass
class ConnectionError(RequestException): pass
class ConnectTimeout(ConnectionError): pass
class Timeout(RequestException): pass
class HTTPError(RequestException):
    def __init__(self, msg, response=None):
        super().__init__(msg); self.response = response
class InvalidURL(RequestException): pass
_exc = types.ModuleType("requests.exceptions")
for _n, _c in dict(RequestException=RequestException, ConnectionError=ConnectionError, ConnectTimeout=ConnectTimeout,
                   Timeout=Timeout, HTTPError=HTTPError, InvalidURL=InvalidURL).items():
    setattr(_exc, _n, _c); setattr(requests, _n, _c)
requests.exceptions = _exc

_REASONS = {200: "OK", 201: "Created", 204: "No Content", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden",
            404: "Not Found", 405: "Method Not Allowed", 409: "Conflict", 415: "Unsupported Media Type", 503: "Service Unavailable"}
class Response:
    def __init__(self, status, text, url, method):
        self.status_code = status; self.text = text; self.url = url; self.reason = _REASONS.get(status, "")
        self.headers = {"Content-Type": "application/json"}; self.content = text.encode(); self.request = types.SimpleNamespace(method=method, url=url)
    @property
    def ok(self): return self.status_code < 400
    def json(self):
        try: return _json.loads(self.text)
        except ValueError as e: raise requests.exceptions.RequestException(f"Expecting value: the body is not JSON ({e})")
    def raise_for_status(self):
        if self.status_code >= 400:
            kind = "Client" if self.status_code < 500 else "Server"
            raise HTTPError(f"{self.status_code} {kind} Error: {self.reason} for url: {self.url}", response=self)
    def __repr__(self): return f"<Response [{self.status_code}]>"

def request(method, url, params=None, data=None, headers=None, json=None, auth=None, verify=True, timeout=None, **kw):
    if params: url += ("&" if "?" in url else "?") + _urlencode(params)
    hdrs = {str(k): str(v) for k, v in (headers or {}).items()}
    body = None
    if json is not None:
        body = _json.dumps(json)
        if not any(k.lower() == "content-type" for k in hdrs): hdrs["Content-Type"] = "application/json"
    elif data is not None:
        body = data if isinstance(data, str) else (data.decode() if isinstance(data, bytes) else _urlencode(data))
    user = None
    if auth is not None:
        u, p = auth if isinstance(auth, (tuple, list)) else (getattr(auth, "username", ""), getattr(auth, "password", ""))
        user = f"{u}:{p}"
    r = _json.loads(_bridge.http(_json.dumps(dict(method=method.upper(), url=url, headers=hdrs, body=body, user=user))))
    if r.get("error"):
        msg = r["error"]
        if "ConnectTimeout" in msg: raise ConnectTimeout(msg)
        if "InvalidURL" in msg: raise InvalidURL(msg)
        raise ConnectionError(msg)
    return Response(r["status"], r["body"], url, method.upper())

for _m in ("get", "post", "put", "patch", "delete", "head", "options"):
    setattr(requests, _m, (lambda m: lambda url, **kw: request(m, url, **kw))(_m))
requests.request = request
requests.Response = Response
class _Auth:
    def __init__(self, username, password): self.username = username; self.password = password
requests.auth = types.ModuleType("requests.auth"); requests.auth.HTTPBasicAuth = _Auth
class Session:
    def __init__(self): self.headers = {}; self.auth = None; self.verify = True
    def request(self, method, url, **kw):
        h = dict(self.headers); h.update(kw.pop("headers", None) or {})
        kw.setdefault("auth", self.auth)
        return request(method, url, headers=h, **kw)
    def __enter__(self): return self
    def __exit__(self, *a): pass
for _m in ("get", "post", "put", "patch", "delete"):
    setattr(Session, _m, (lambda m: lambda self, url, **kw: self.request(m, url, **kw))(_m))
requests.Session = Session
urllib3 = types.ModuleType("urllib3"); urllib3.disable_warnings = lambda *a, **k: None
urllib3.exceptions = types.SimpleNamespace(InsecureRequestWarning=Warning)
requests.packages = types.SimpleNamespace(urllib3=urllib3)
sys.modules.update({"requests": requests, "requests.exceptions": _exc, "requests.auth": requests.auth, "urllib3": urllib3})

# ---------------- netmiko (SSH to IOS devices) ----------------
netmiko = types.ModuleType("netmiko")
class NetmikoTimeoutException(Exception): pass
class NetmikoAuthenticationException(Exception): pass
_nexc = types.ModuleType("netmiko.exceptions")
_nexc.NetmikoTimeoutException = NetmikoTimeoutException; _nexc.NetmikoAuthenticationException = NetmikoAuthenticationException
netmiko.NetmikoTimeoutException = NetmikoTimeoutException; netmiko.NetmikoAuthenticationException = NetmikoAuthenticationException
netmiko.exceptions = _nexc

class ConnectHandler:
    def __init__(self, device_type=None, host=None, ip=None, username=None, password=None, secret=None, port=22, **kw):
        if device_type not in ("cisco_ios", "cisco_xe", "cisco_ios_ssh"):
            raise ValueError(f"Unsupported 'device_type' currently supported platforms are: cisco_ios cisco_xe (got {device_type!r})")
        self.host = host or ip
        if not self.host: raise ValueError("Either ip or host must be set")
        self.username, self.password = username or "", password or ""
        self._prompt = self._call([], False)["prompt"]
    def _call(self, cmds, config):
        r = _json.loads(_bridge.ssh(_json.dumps(dict(host=self.host, username=self.username, password=self.password, commands=cmds, config=config))))
        if r.get("error"):
            e = r["error"]
            raise (NetmikoAuthenticationException if "Authentication" in e else NetmikoTimeoutException)(e.split(": ", 1)[-1])
        return r
    def send_command(self, command_string, **kw): return self._call([command_string], False)["output"].rstrip("\n")
    def send_config_set(self, config_commands=None, **kw):
        if isinstance(config_commands, str): config_commands = [config_commands]
        return self._call(list(config_commands or []), True)["output"]
    def save_config(self, *a, **k): return self._call(["write memory"], False)["output"]
    def enable(self, *a, **k): return ""
    def find_prompt(self, *a, **k): return self._prompt
    def disconnect(self): pass
    def __enter__(self): return self
    def __exit__(self, *a): self.disconnect()
netmiko.ConnectHandler = ConnectHandler
sys.modules.update({"netmiko": netmiko, "netmiko.exceptions": _nexc})
`;

async function init() {
  postMessage({ type: 'status', text: 'Starting Python (first run downloads about 12 MB)…' });
  const py = await loadPyodide({ indexURL: '/pyodide/' });
  py.registerJsModule('labpane_bridge', {
    http: (payload) => post(`${base()}/py/http`, JSON.parse(payload)),
    ssh: (payload) => post(`${base()}/py/ssh`, JSON.parse(payload)),
  });
  py.runPython(SHIMS);
  py.setStdout({ batched: (s) => postMessage({ type: 'out', text: s + '\n' }) });
  py.setStderr({ batched: (s) => postMessage({ type: 'err', text: s + '\n' }) });
  return py;
}

onmessage = async (e) => {
  const m = e.data;
  if (m.type !== 'run') return;
  ctx = { lab: m.lab, node: m.node };
  try {
    pyReady ??= init();
    const py = await pyReady;
    postMessage({ type: 'status', text: `Running ${m.file}…` });
    // A fresh namespace each run, like starting python3 again.
    const ns = py.globals.get('dict')();
    ns.set('__name__', '__main__');
    ns.set('__file__', m.file);
    await py.runPythonAsync(m.code, { globals: ns, filename: m.file });
    ns.destroy();
    postMessage({ type: 'done', ok: true });
  } catch (err) {
    let msg = String(err && err.message ? err.message : err);
    // Keep the learner's frames: drop Pyodide's own lines from the traceback.
    msg = msg
      .split('\n')
      .filter((l, i, a) => !/_pyodide|pyodide\/|<exec>|eval_code|run_async|coroutine/.test(l) || i === a.length - 1)
      .join('\n');
    postMessage({ type: 'done', ok: false, error: msg });
  }
};
