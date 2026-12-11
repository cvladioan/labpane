// Client for the host lab helper (helper/labpane_helper.py) over its Unix socket.
// When the socket is missing, labs are reported as unavailable and nothing else changes.
import net from 'node:net';
import { existsSync } from 'node:fs';
import type { Topology } from './types.js';

export const HELPER_SOCKET = process.env.LABPANE_HELPER_SOCKET ?? '/run/labpane/helper.sock';

export interface LabMeta {
  id: string;
  track: string;
  title: string;
  description: string;
  cli?: string;
  nodes: Record<string, { kind: 'router' | 'switch' | 'host'; shell: string[] }>;
  topology?: Topology;
}
export interface LabInfo {
  id: string;
  meta: LabMeta;
  nodes: Record<string, string>; // node -> container state ("running", ...)
}

export const labsAvailable = () => existsSync(HELPER_SOCKET);

/** One request, one JSON line back. */
export function helperCall<T = any>(req: Record<string, unknown>, timeoutMs = 30_000): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!labsAvailable()) return reject(new Error('Real labs are not installed on this server (no lab helper socket).'));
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
  const r = await helperCall<{ ok: boolean; labs: LabInfo[]; error?: string }>({ op: 'list' });
  if (!r.ok) throw new Error(r.error ?? 'list failed');
  return r.labs;
}

export async function getLab(id: string): Promise<LabInfo | undefined> {
  return (await listLabs()).find((l) => l.id === id);
}

export const deployLab = (lab: string) =>
  helperCall<{ ok: boolean; output?: string; error?: string; nodes?: Record<string, string> }>({ op: 'deploy', lab }, 15 * 60_000);

export const destroyLab = (lab: string) =>
  helperCall<{ ok: boolean; output?: string; error?: string }>({ op: 'destroy', lab }, 5 * 60_000);

export const execLab = (lab: string, node: string, command: string) =>
  helperCall<{ ok: boolean; output?: string; error?: string }>({ op: 'exec', lab, node, argv: [command] }, 60_000);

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
