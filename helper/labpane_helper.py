#!/usr/bin/env python3
"""Labpane lab helper: runs on the host as root and gives the Labpane container a
narrow API over a Unix socket instead of the Docker socket.

It can only: list the lab templates in LABS_DIR, deploy/destroy them with
containerlab (one lab at a time), run allow-listed read-only commands on lab
nodes, and open the node's fixed shell (from the lab's meta.json) as a PTY.

Protocol: the client sends one JSON line. Replies are one JSON line, except
"shell", which replies {"ok": true} and then switches to frames:
  1 byte type + 4 byte big-endian length + payload
  types: b"d" data (both ways), b"r" resize {"cols","rows"} (client->helper),
         b"x" exit {"code"} (helper->client, then close)
Stdlib only, so it runs on a stock Ubuntu host.
"""
import json
import os
import pty
import re
import select
import signal
import socket
import socketserver
import struct
import subprocess
import fcntl
import termios
import threading
import grp
import shlex
import time

LABS_DIR = os.environ.get("LABPANE_LABS_DIR", "/opt/labpane/labs")
SOCKET = os.environ.get("LABPANE_HELPER_SOCKET", "/run/labpane/helper.sock")
SOCKET_GROUP = os.environ.get("LABPANE_HELPER_GROUP", "")  # group allowed to connect
CLAB = os.environ.get("LABPANE_CLAB_BIN", "containerlab")
DOCKER = os.environ.get("LABPANE_DOCKER_BIN", "docker")
PREFIX = "lp-"
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
NODE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,30}$")
# Read-only commands the tutor may run. Checked here, because this is the trust boundary.
SAFE_ARG = re.compile(r"^[A-Za-z0-9 ._:/,|-]{0,200}$")
deploy_lock = threading.Lock()
KIND = os.environ.get("LABPANE_KIND_BIN", "kind")
KIND_CLUSTER = "cka"
KIND_NODES = {"controlplane": "cka-control-plane", "worker": "cka-worker"}
KIND_KUBECONFIG = os.environ.get("LABPANE_KIND_KUBECONFIG", "/opt/labpane/kind-kubeconfig")
TASK_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,80}$")
kind_lock = threading.Lock()


def log(*a):
    print(*a, flush=True)


def load_lab(lab_id):
    if not isinstance(lab_id, str) or not ID_RE.match(lab_id):
        raise ValueError("bad lab id")
    d = os.path.join(LABS_DIR, lab_id)
    with open(os.path.join(d, "meta.json")) as f:
        meta = json.load(f)
    if meta.get("engine") == "kind":
        return meta, d
    topo = os.path.join(d, "lab.clab.yml")
    with open(topo) as f:
        m = re.search(r"^name:\s*(\S+)\s*$", f.read(), re.M)
    if not m or m.group(1) != PREFIX + lab_id:
        raise ValueError(f"lab.clab.yml name must be {PREFIX}{lab_id}")
    return meta, topo


def lab_ids():
    out = []
    for name in sorted(os.listdir(LABS_DIR)):
        if ID_RE.match(name) and os.path.isfile(os.path.join(LABS_DIR, name, "meta.json")):
            out.append(name)
    return out


def containers(lab_name=None):
    """Containers of Labpane labs: {lab: {node: state}}."""
    flt = f"label=containerlab={lab_name}" if lab_name else "label=containerlab"
    r = subprocess.run([DOCKER, "ps", "-a", "--filter", flt, "--format", "{{json .}}"],
                       capture_output=True, text=True, timeout=30)
    labs = {}
    for line in r.stdout.splitlines():
        try:
            c = json.loads(line)
        except ValueError:
            continue
        labels = dict(kv.split("=", 1) for kv in c.get("Labels", "").split(",") if "=" in kv)
        lab = labels.get("containerlab", "")
        node = labels.get("clab-node-name", "")
        if lab.startswith(PREFIX) and node:
            labs.setdefault(lab, {})[node] = c.get("State", "")
    return labs


def container_name(lab_id, node, meta):
    if not isinstance(node, str) or not NODE_RE.match(node) or node not in meta.get("nodes", {}):
        raise ValueError("unknown node")
    return f"clab-{PREFIX}{lab_id}-{node}"


def run(cmd, timeout):
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    return r.returncode, (r.stdout + r.stderr)[-8000:]


def is_kind(meta):
    return meta.get("engine") == "kind"


def kind_nodes():
    """State of the kind cluster's node containers: {node: state}."""
    r = subprocess.run([DOCKER, "ps", "-a", "--filter", f"label=io.x-k8s.kind.cluster={KIND_CLUSTER}",
                        "--format", "{{.Names}} {{.State}}"], capture_output=True, text=True, timeout=30)
    by_container = dict(line.split(" ", 1) for line in r.stdout.splitlines() if " " in line)
    return {n: by_container[c] for n, c in KIND_NODES.items() if c in by_container}


def kind_container(node):
    if node not in KIND_NODES:
        raise ValueError("unknown node")
    return KIND_NODES[node]


def kind_env(node):
    return ["-e", "KUBECONFIG=/etc/kubernetes/admin.conf"] if node == "controlplane" else []


def node_script(node, script, timeout, prefix="set -euo pipefail\n"):
    """Run a trusted script (from the lab template) inside a kind node as root."""
    body = prefix + "source /usr/local/lib/labpane/lib.sh\n" + script
    r = subprocess.run([DOCKER, "exec", "-i", *kind_env(node), kind_container(node), "bash", "-s"],
                       input=body, capture_output=True, text=True, timeout=timeout)
    return r.returncode, (r.stdout + r.stderr)[-8000:]


def allowed_check(command):
    """Read-only check commands for kind nodes. Mirrors server/src/k8s/allow.ts (same test vectors)."""
    if not isinstance(command, str) or len(command) > 2000:
        return None
    try:
        lex = shlex.shlex(command, posix=True, punctuation_chars="|&;<>()")
        lex.whitespace_split = True
        lex.commenters = ""
        argv = list(lex)
    except ValueError:
        return None
    if not argv or any(a and all(c in "|&;<>()" for c in a) for a in argv):
        return None
    if any("$" in a or "`" in a for a in argv) and not _quoted_dollar_ok(command):
        return None
    if any(len(a) > 400 for a in argv):
        return None
    cmd, rest = argv[0], argv[1:]
    first = next((a for a in rest if not a.startswith("-")), "")
    if cmd == "kubectl":
        return argv if _kubectl_ok(rest) else None
    if cmd == "helm":
        return argv if first in ("list", "ls", "status", "get", "history") else None
    if cmd == "etcdctl":
        return argv if first in ("endpoint", "member", "get", "snapshot") and "save" not in rest and "restore" not in rest else None
    if cmd == "etcdutl":
        return argv if first == "snapshot" and "status" in rest else None
    if cmd == "crictl":
        return argv if first in ("ps", "pods", "images", "inspect", "inspectp", "logs") else None
    if cmd == "systemctl":
        return argv if first in ("is-active", "is-enabled", "status", "cat", "show") else None
    if cmd == "sysctl":
        return argv if rest and all(re.match(r"^[a-zA-Z0-9_.\-]+$", a) and a not in ("-w", "--write") for a in rest) else None
    if cmd == "openssl":
        return argv if rest[:1] == ["x509"] and "-noout" in rest and not any(a in ("-out", "-signkey", "-req") for a in rest) else None
    if cmd == "kubeadm":
        return argv if rest[:2] == ["certs", "check-expiration"] or rest[:1] == ["version"] else None
    if cmd in ("kubelet", "containerd"):
        return argv if rest in (["--version"], ["-v"]) else None
    if cmd in ("cat", "ls", "stat", "grep", "head", "tail", "wc", "sha256sum", "test", "readlink"):
        return argv if not any(re.match(r"^--(output|delete|exec)", a) for a in rest) else None
    return None


def _quoted_dollar_ok(command):
    """$ and backquotes are fine inside quotes (checks run without a shell), never outside them."""
    out, q = [], None
    for c in command:
        if q:
            if c == q:
                q = None
            continue
        if c in "'\"":
            q = c
        elif c in "$`":
            return False
    return True


KUBECTL_READ = {"get", "describe", "logs", "top", "version", "api-resources", "api-versions", "explain", "cluster-info", "events"}
KUBECTL_SUB = {"auth": ("can-i", "whoami"), "config": ("view", "get-contexts", "current-context", "get-clusters", "get-users"),
               "rollout": ("status", "history")}
EXEC_CMDS = {"cat", "ls", "env", "printenv", "wget", "nslookup", "nc", "getent", "id"}
KUBECTL_VALUE_FLAGS = {"-n", "--namespace", "--kubeconfig", "--context", "--as", "--as-group", "--cluster", "--user", "-s",
                       "--server", "--token", "-l", "--selector", "-o", "--output", "-c", "--container", "--field-selector",
                       "--sort-by", "--request-timeout", "--tail", "--since"}
BAD_KUBECTL_FLAGS = re.compile(r"^--(raw|exec-|cache-dir|password|username|client-key|client-certificate)")


def _kubectl_ok(args):
    words, dashdash, i = [], -1, 0
    while i < len(args):
        a = args[i]
        if a == "--":
            dashdash = i
            break
        if BAD_KUBECTL_FLAGS.match(a):
            return False
        if a.startswith("-"):
            if a in KUBECTL_VALUE_FLAGS:
                i += 1
            i += 1
            continue
        words.append(a)
        i += 1
    if not words:
        return False
    verb = words[0]
    if verb == "exec":
        inner = args[dashdash + 1:] if dashdash >= 0 else []
        return bool(inner) and inner[0] in EXEC_CMDS
    if dashdash >= 0:
        return False
    if verb in KUBECTL_READ:
        return True
    return verb in KUBECTL_SUB and len(words) > 1 and words[1] in KUBECTL_SUB[verb]


def kind_deploy(lab_dir, rebuild=False):
    with kind_lock:
        nodes = kind_nodes()
        if not rebuild and nodes and all(v == "running" for v in nodes.values()) and len(nodes) == len(KIND_NODES):
            return {"ok": True, "output": "cluster already running", "nodes": nodes}
        if nodes and not rebuild and all(v in ("exited", "created") for v in nodes.values()):
            # Stopped (e.g. after a host reboot): start the containers again.
            run([DOCKER, "start", *KIND_NODES.values()], 120)
            code, out = node_script("controlplane", "bash /usr/local/lib/labpane/heal.sh cluster", 300, prefix="")
            return {"ok": code == 0, "output": out, "nodes": kind_nodes()}
        run([KIND, "delete", "cluster", "--name", KIND_CLUSTER, "--kubeconfig", KIND_KUBECONFIG], 300)
        code, out = run([KIND, "create", "cluster", "--config", os.path.join(lab_dir, "kind.yaml"),
                         "--kubeconfig", KIND_KUBECONFIG, "--wait", "180s"], 900)
        if code != 0:
            return {"ok": False, "output": out}
        code2, out2 = run(["bash", os.path.join(lab_dir, "bootstrap.sh")], 1200)
        return {"ok": code2 == 0, "output": (out + "\n" + out2)[-8000:], "nodes": kind_nodes()}


def kind_task(lab_dir, task):
    """Heal the cluster, then run the task's setup scripts (worker first, then controlplane)."""
    if not isinstance(task, str) or not TASK_RE.match(task):
        raise ValueError("bad task id")
    scripts = {n: os.path.join(lab_dir, "tasks", f"{task}.{n}.sh") for n in ("worker", "controlplane")}
    if not any(os.path.isfile(f) for f in scripts.values()):
        raise ValueError("unknown task")
    with kind_lock:
        log_out = []
        for n in ("worker", "controlplane"):
            code, out = node_script(n, "bash /usr/local/lib/labpane/heal.sh node", 300, prefix="")
            log_out.append(out)
        code, out = node_script("controlplane", "bash /usr/local/lib/labpane/heal.sh cluster", 400, prefix="")
        log_out.append(out)
        if code != 0:
            return {"ok": False, "error": "could not heal the cluster", "output": "\n".join(log_out)[-4000:]}
        for n in ("worker", "controlplane"):
            if os.path.isfile(scripts[n]):
                with open(scripts[n]) as f:
                    code, out = node_script(n, f.read(), 300)
                log_out.append(out)
                if code != 0:
                    return {"ok": False, "error": f"setup failed on {n}", "output": "\n".join(log_out)[-4000:]}
        return {"ok": True, "output": "\n".join(log_out)[-4000:]}


def cmd_task(req):
    meta, lab_dir = load_lab(req.get("lab"))
    if not is_kind(meta):
        return {"ok": False, "error": "tasks are only for cluster labs"}
    return kind_task(lab_dir, req.get("task"))


def cmd_list(_req):
    running = containers()
    labs = []
    for lab_id in lab_ids():
        try:
            meta, _ = load_lab(lab_id)
        except Exception as e:  # noqa: BLE001
            log("skip", lab_id, e)
            continue
        nodes = kind_nodes() if is_kind(meta) else running.get(PREFIX + lab_id, {})
        labs.append({"id": lab_id, "meta": meta, "nodes": nodes})
    return {"ok": True, "labs": labs}


def cmd_deploy(req):
    meta, topo = load_lab(req.get("lab"))
    if is_kind(meta):
        return kind_deploy(topo, bool(req.get("rebuild")))
    if not deploy_lock.acquire(blocking=False):
        return {"ok": False, "error": "another deploy is running"}
    try:
        # One lab at a time: the server is small.
        for lab in containers():
            other = lab[len(PREFIX):]
            if other != req["lab"] and other in lab_ids():
                _, other_topo = load_lab(other)
                run([CLAB, "destroy", "-t", other_topo, "--cleanup"], 300)
        code, out = run([CLAB, "deploy", "-t", topo, "--reconfigure"], 900)
        return {"ok": code == 0, "output": out, "nodes": containers(PREFIX + req["lab"]).get(PREFIX + req["lab"], {})}
    finally:
        deploy_lock.release()


def cmd_destroy(req):
    meta, topo = load_lab(req.get("lab"))
    if is_kind(meta):
        with kind_lock:
            code, out = run([KIND, "delete", "cluster", "--name", KIND_CLUSTER, "--kubeconfig", KIND_KUBECONFIG], 300)
        return {"ok": code == 0, "output": out}
    with deploy_lock:
        code, out = run([CLAB, "destroy", "-t", topo, "--cleanup"], 300)
    return {"ok": code == 0, "output": out}


def allowed_exec(kind, argv):
    """Map a requested read-only command to argv inside the node, or None."""
    if not isinstance(argv, list) or not argv or not all(isinstance(a, str) and SAFE_ARG.match(a) for a in argv):
        return None
    if kind == "router":
        # One vtysh show/ping/traceroute command, e.g. ["show ip route"].
        line = " ".join(argv).strip()
        if re.match(r"^(show|sh) [a-z0-9 ._:/-]+$", line):
            return ["vtysh", "-c", line]
        # vtysh "ping" never stops (no count), so run a bounded ping/traceroute in the router's namespace.
        if not re.match(r"^(ping|traceroute) [0-9a-f.:]+$", line):
            return None
    words = " ".join(argv).split()
    if words[:1] == ["ping"] and len(words) == 2 and re.match(r"^[0-9a-f.:]+$", words[1]):
        return ["ping", "-c", "3", "-W", "1", words[1]]
    if words[:1] == ["traceroute"] and len(words) == 2 and re.match(r"^[0-9a-f.:]+$", words[1]):
        return ["traceroute", "-n", "-w", "1", "-m", "8", words[1]]
    if words in (["ip", "addr"], ["ip", "route"], ["ip", "neigh"], ["ip", "-6", "route"], ["ip", "link"]):
        return words
    return None


def cmd_exec(req):
    meta, _ = load_lab(req.get("lab"))
    if is_kind(meta):
        node = req.get("node")
        argv = req.get("argv")
        argv = allowed_check(argv[0]) if isinstance(argv, list) and len(argv) == 1 else None
        if not argv:
            return {"ok": False, "error": "command not allowed (read-only checks only)"}
        try:
            r = subprocess.run([DOCKER, "exec", *kind_env(node), kind_container(node), *argv],
                               capture_output=True, text=True, timeout=45)
        except subprocess.TimeoutExpired:
            return {"ok": True, "output": "(timed out)", "code": 124}
        # Checks match the output whatever the exit code (a NotFound error is an answer too).
        return {"ok": True, "output": (r.stdout + r.stderr)[-8000:], "code": r.returncode}
    name = container_name(req["lab"], req.get("node"), meta)
    kind = meta["nodes"][req["node"]].get("kind", "host")
    inner = allowed_exec(kind, req.get("argv"))
    if not inner:
        return {"ok": False, "error": "command not allowed (read-only show/ping/traceroute/ip commands only)"}
    code, out = run([DOCKER, "exec", name, *inner], 30)
    return {"ok": code == 0, "output": out}


def send_frame(sock, t, payload):
    sock.sendall(t + struct.pack(">I", len(payload)) + payload)


def cmd_shell(req, sock):
    meta, _ = load_lab(req.get("lab"))
    if is_kind(meta):
        name = kind_container(req.get("node"))
        shell = [*kind_env(req.get("node")), name, "bash", "-l"]
    else:
        name = container_name(req["lab"], req.get("node"), meta)
        shell = [name, *meta["nodes"][req["node"]].get("shell", ["sh"])]
    cols, rows = int(req.get("cols", 100)), int(req.get("rows", 30))
    pid, fd = pty.fork()
    if pid == 0:
        os.environ["TERM"] = "xterm-256color"
        os.execvp(DOCKER, [DOCKER, "exec", "-it", "-e", "TERM=xterm-256color", *shell])
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
    sock.sendall(b'{"ok": true}\n')
    buf = b""
    try:
        while True:
            r, _, _ = select.select([fd, sock], [], [], 1.0)
            if fd in r:
                try:
                    data = os.read(fd, 65536)
                except OSError:
                    data = b""
                if not data:
                    break
                send_frame(sock, b"d", data)
            if sock in r:
                chunk = sock.recv(65536)
                if not chunk:
                    break
                buf += chunk
                while len(buf) >= 5:
                    t, n = buf[:1], struct.unpack(">I", buf[1:5])[0]
                    if n > 1 << 20:
                        return
                    if len(buf) < 5 + n:
                        break
                    payload, buf = buf[5:5 + n], buf[5 + n:]
                    if t == b"d":
                        os.write(fd, payload)
                    elif t == b"r":
                        sz = json.loads(payload)
                        fcntl.ioctl(fd, termios.TIOCSWINSZ,
                                    struct.pack("HHHH", int(sz["rows"]), int(sz["cols"]), 0, 0))
    finally:
        try:
            os.kill(pid, signal.SIGHUP)
        except ProcessLookupError:
            pass
        _, status = os.waitpid(pid, 0)
        try:
            send_frame(sock, b"x", json.dumps({"code": os.waitstatus_to_exitcode(status)}).encode())
        except OSError:
            pass
        os.close(fd)


HANDLERS = {"list": cmd_list, "deploy": cmd_deploy, "destroy": cmd_destroy, "exec": cmd_exec, "task": cmd_task}


class Handler(socketserver.BaseRequestHandler):
    def handle(self):
        sock = self.request
        f = sock.makefile("rb")
        line = f.readline(65536)
        try:
            req = json.loads(line)
            op = req.get("op")
            log("op", op, req.get("lab"), req.get("node"))
            if op == "shell":
                cmd_shell(req, sock)
                return
            fn = HANDLERS.get(op)
            res = fn(req) if fn else {"ok": False, "error": "unknown op"}
        except Exception as e:  # noqa: BLE001
            res = {"ok": False, "error": str(e)[:500]}
        try:
            sock.sendall((json.dumps(res) + "\n").encode())
        except OSError:
            pass


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True


def main():
    os.makedirs(os.path.dirname(SOCKET), exist_ok=True)
    if os.path.exists(SOCKET):
        os.unlink(SOCKET)
    srv = Server(SOCKET, Handler)
    if SOCKET_GROUP:
        gid = int(SOCKET_GROUP) if SOCKET_GROUP.isdigit() else grp.getgrnam(SOCKET_GROUP).gr_gid
        os.chown(SOCKET, 0, gid)
        os.chmod(SOCKET, 0o660)
    else:
        os.chmod(SOCKET, 0o600)
    log(f"labpane-helper listening on {SOCKET}, labs in {LABS_DIR}")
    srv.serve_forever()


if __name__ == "__main__":
    main()
