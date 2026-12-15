// Client for the host lab helper (helper/labpane_helper.py) over its Unix socket.
// When the socket is missing, labs are reported as unavailable and nothing else changes.
import { isOwner } from './db.js';
import net from 'node:net';
import { existsSync } from 'node:fs';
import type { Topology } from './types.js';
import { isSimLab, simList, simDeploy, simDestroy, simExec, simShell, simDefs } from './sim/labs.js';

export const HELPER_SOCKET = process.env.LABPANE_HELPER_SOCKET ?? '/run/labpane/helper.sock';

export interface LabMeta {
  id: string;
  track: string;
  title: string;
  description: string;
  cli?: string;
  nodes: Record<string, { kind: 'router' | 'switch' | 'host'; label?: string; shell: string[] }>;
  topology?: Topology;
  sim?: boolean; // runs in Labpane's own IOS simulator (no helper needed)
  engine?: 'kind'; // a real Kubernetes cluster (kind) instead of containerlab
}
export interface LabInfo {
  id: string;
  meta: LabMeta;
  nodes: Record<string, string>; // node -> container state ("running", ...)
}

// Real labs run on the server's containerlab, one lab at a time for the whole machine: owner account only.
export const helperAvailable = () => isOwner() && existsSync(HELPER_SOCKET);
/** Labs exist when the containerlab helper is installed or simulator labs are defined. */
export const labsAvailable = () => helperAvailable() || simDefs().size > 0;

/** One request, one JSON line back. */
export function helperCall<T = any>(req: Record<string, unknown>, timeoutMs = 30_000): Promise<T> {
  if (!isOwner()) return Promise.reject(new Error('Real router labs are only on the owner account. Simulator labs work for everyone.'));
  return new Promise((resolve, reject) => {
    if (!helperAvailable()) return reject(new Error('Real labs are not installed on this server (no lab helper socket).'));
    const sock = net.createConnection(HELPER_SOCKET);
    let buf = '';
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error('Lab helper timed out'));
    }, timeoutMs);
    sock.on('connect', () => sock.write(JSON.stringify(req) + '\n'));
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      const nl = buf.indexOf('\n');
      if (nl >= 0) {
        clearTimeout(timer);
        sock.end();
        try {
          resolve(JSON.parse(buf.slice(0, nl)));
        } catch (e) {
          reject(e);
        }
      }
    });
    sock.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

export async function listLabs(): Promise<LabInfo[]> {
  const sim = simList() as LabInfo[];
  if (!helperAvailable()) return sim;
  const r = await helperCall<{ ok: boolean; labs: LabInfo[]; error?: string }>({ op: 'list' }).catch((e) => ({ ok: false, labs: [], error: String(e?.message ?? e) }));
  if (!r.ok) {
    if (sim.length) return sim;
    throw new Error(r.error ?? 'list failed');
  }
  return [...sim, ...r.labs];
}

export async function getLab(id: string): Promise<LabInfo | undefined> {
  return (await listLabs()).find((l) => l.id === id);
}

export const deployLab = async (lab: string, rebuild = false) =>
  isSimLab(lab) ? simDeploy(lab) : helperCall<{ ok: boolean; output?: string; error?: string; nodes?: Record<string, string> }>({ op: 'deploy', lab, rebuild }, 40 * 60_000);

export const destroyLab = async (lab: string) =>
  isSimLab(lab) ? simDestroy(lab) : helperCall<{ ok: boolean; output?: string; error?: string }>({ op: 'destroy', lab }, 5 * 60_000);

/** Cluster labs: heal the cluster and run a task's setup scripts (from the lab template). */
export const setupTask = async (lab: string, task: string) =>
  helperCall<{ ok: boolean; output?: string; error?: string }>({ op: 'task', lab, task }, 20 * 60_000);

export const execLab = async (lab: string, node: string, command: string) =>
  isSimLab(lab) ? simExec(lab, node, command) : helperCall<{ ok: boolean; output?: string; error?: string }>({ op: 'exec', lab, node, argv: [command] }, 60_000);

export interface ShellStream {
  write(data: Buffer | string): void;
  resize(cols: number, rows: number): void;
  close(): void;
}

/** Open the node's shell as a framed PTY stream (see the helper's protocol notes). */
export function openShell(
  lab: string,
  node: string,
  size: { cols: number; rows: number },
  on: { data: (b: Buffer) => void; exit: (info: { code?: number; error?: string }) => void },
): ShellStream {
  if (isSimLab(lab)) return simShell(lab, node, on);
  if (!isOwner()) {
    setTimeout(() => on.exit({ error: 'Real router labs are only on the owner account.' }));
    return { write() {}, resize() {}, close() {} };
  }
  const sock = net.createConnection(HELPER_SOCKET);
  let started = false;
  let ended = false;
  let buf = Buffer.alloc(0);
  const finish = (info: { code?: number; error?: string }) => {
    if (ended) return;
    ended = true;
    on.exit(info);
    sock.destroy();
  };
  const frame = (t: string, payload: Buffer) => {
    const head = Buffer.alloc(5);
    head.write(t, 0, 'latin1');
    head.writeUInt32BE(payload.length, 1);
    sock.write(Buffer.concat([head, payload]));
  };
  sock.on('connect', () => sock.write(JSON.stringify({ op: 'shell', lab, node, ...size }) + '\n'));
  sock.on('data', (d: Buffer) => {
    buf = Buffer.concat([buf, d]);
    if (!started) {
      const nl = buf.indexOf(0x0a);
      if (nl < 0) return;
      const head = JSON.parse(buf.subarray(0, nl).toString('utf8'));
      buf = buf.subarray(nl + 1);
      if (!head.ok) return finish({ error: head.error ?? 'shell failed' });
      started = true;
    }
    while (buf.length >= 5) {
      const t = String.fromCharCode(buf[0]);
      const n = buf.readUInt32BE(1);
      if (buf.length < 5 + n) break;
      const payload = buf.subarray(5, 5 + n);
      buf = buf.subarray(5 + n);
      if (t === 'd') on.data(Buffer.from(payload));
      else if (t === 'x') finish(JSON.parse(payload.toString('utf8')));
    }
  });
  sock.on('error', (e) => finish({ error: e.message }));
  sock.on('close', () => finish({}));
  return {
    write: (data) => started && !ended && frame('d', Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8')),
    resize: (cols, rows) => started && !ended && frame('r', Buffer.from(JSON.stringify({ cols, rows }))),
    close: () => finish({}),
  };
}
