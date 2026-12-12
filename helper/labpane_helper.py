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


def log(*a):
    print(*a, flush=True)


def load_lab(lab_id):
    if not isinstance(lab_id, str) or not ID_RE.match(lab_id):
        raise ValueError("bad lab id")
    d = os.path.join(LABS_DIR, lab_id)
    with open(os.path.join(d, "meta.json")) as f:
        meta = json.load(f)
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


def cmd_list(_req):
    running = containers()
    labs = []
    for lab_id in lab_ids():
        try:
            meta, _ = load_lab(lab_id)
        except Exception as e:  # noqa: BLE001
            log("skip", lab_id, e)
            continue
        labs.append({"id": lab_id, "meta": meta, "nodes": running.get(PREFIX + lab_id, {})})
    return {"ok": True, "labs": labs}


def cmd_deploy(req):
    meta, topo = load_lab(req.get("lab"))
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
    _, topo = load_lab(req.get("lab"))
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
    name = container_name(req["lab"], req.get("node"), meta)
    shell = meta["nodes"][req["node"]].get("shell", ["sh"])
    cols, rows = int(req.get("cols", 100)), int(req.get("rows", 30))
    pid, fd = pty.fork()
    if pid == 0:
        os.environ["TERM"] = "xterm-256color"
        os.execvp(DOCKER, [DOCKER, "exec", "-it", "-e", "TERM=xterm-256color", name, *shell])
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


HANDLERS = {"list": cmd_list, "deploy": cmd_deploy, "destroy": cmd_destroy, "exec": cmd_exec}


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
