// Timed speed drills: batches of 20 quick subnetting/arithmetic questions, rebuilt from a seed and graded server-side.
import { db } from '../db.js';
import { rng, type Rng } from './rng.js';
import { checkAnswer } from './check.js';
import { compress6 } from './ipv6.js';
import type { PracticeItem } from './types.js';

db.exec(`CREATE TABLE IF NOT EXISTS speed_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  count INTEGER NOT NULL,
  correct INTEGER NOT NULL,
  seconds INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);`);

export const BATCH = 20;

const toIp = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
const maskOf = (p: number) => (p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0);
const randIp = (r: Rng) => toIp(((r.pick([10, 172, 192]) << 24) | (r.int(0, 255) << 16) | (r.int(0, 255) << 8) | r.int(1, 254)) >>> 0);
const ipInt = (ip: string) => ip.split('.').reduce((a, o) => ((a << 8) | Number(o)) >>> 0, 0);
const ord = (n: number) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

type Q = Pick<PracticeItem, 'prompt' | 'kind'> & { answer: string };

export const SPEED_KINDS: Record<string, { title: string; target: number; gen: (r: Rng) => Q }> = {
  'mask-prefix': {
    title: 'Mask ↔ prefix',
    target: 120,
    gen: (r) => {
      const p = r.int(8, 30);
      return r.next() < 0.5
        ? { prompt: `Prefix length of mask **${toIp(maskOf(p))}**?`, kind: 'prefix', answer: String(p) }
        : { prompt: `Dotted mask for **/${p}**?`, kind: 'ip', answer: toIp(maskOf(p)) };
    },
  },
  'subnet-math': {
    title: 'Network, broadcast, first and last host',
    target: 300,
    gen: (r) => {
      const p = r.int(17, 30);
      const ip = randIp(r);
      const net = (ipInt(ip) & maskOf(p)) >>> 0;
      const bc = (net | (~maskOf(p) >>> 0)) >>> 0;
      const [label, ans] = r.pick([
        ['network address', net],
        ['broadcast address', bc],
        ['first usable host', net + 1],
        ['last usable host', bc - 1],
      ] as const);
      return { prompt: `The **${label}** of **${ip}/${p}**?`, kind: 'ip', answer: toIp(ans >>> 0) };
    },
  },
  hosts: {
    title: 'Hosts per prefix',
    target: 100,
    gen: (r) => {
      const p = r.int(16, 30);
      return { prompt: `Usable hosts in a **/${p}** subnet?`, kind: 'number', answer: String(2 ** (32 - p) - 2) };
    },
  },
  'nth-subnet': {
    title: 'Which subnet',
    target: 240,
    gen: (r) => {
      const base = r.int(24, 26);
      const p = r.int(base + 2, 30);
      const n = r.int(2, Math.min(2 ** (p - base), 12));
      const baseNet = (ipInt(randIp(r)) & maskOf(base)) >>> 0;
      const net = baseNet + (n - 1) * 2 ** (32 - p);
      return { prompt: `The **${ord(n)} /${p}** subnet of **${toIp(baseNet)}/${base}** (the first one is number 1)?`, kind: 'ip', answer: toIp(net >>> 0) };
    },
  },
  wildcard: {
    title: 'Wildcard from mask',
    target: 120,
    gen: (r) => {
      const p = r.int(8, 30);
      return { prompt: `Wildcard mask for **${toIp(maskOf(p))}**?`, kind: 'ip', answer: toIp(~maskOf(p) >>> 0) };
    },
  },
  binary: {
    title: 'Binary ↔ decimal',
    target: 150,
    gen: (r) => {
      const n = r.int(0, 255);
      const b = n.toString(2).padStart(8, '0');
      return r.next() < 0.5
        ? { prompt: `**${b}** in decimal?`, kind: 'number', answer: String(n) }
        : { prompt: `**${n}** as 8 binary bits?`, kind: 'text', answer: b };
    },
  },
  'ipv6-compress': {
    title: 'IPv6 compress',
    target: 300,
    gen: (r) => {
      const g = Array.from({ length: 8 }, () => (r.next() < 0.45 ? 0 : r.next() < 0.5 ? r.int(1, 0xff) : r.int(1, 0xffff)));
      g[0] = r.pick([0x2001, 0xfe80, 0x2001, 0xfd00]);
      if (g[0] === 0x2001) g[1] = 0xdb8;
      const full = g.map((x) => x.toString(16).padStart(4, '0')).join(':');
      return { prompt: `Shortest form of **${full}**?`, kind: 'text', answer: compress6(full) };
    },
  },
};

const item = (kind: string, seed: number, i: number): PracticeItem => {
  const r = rng(seed + i * 7919);
  const q = SPEED_KINDS[kind].gen(r);
  return { id: `speed:${kind}:${seed}:${i}`, type: 'short', prompt: q.prompt, kind: q.kind, answer: [q.answer] };
};

export function speedBatch(kind: string, seed: number) {
  return Array.from({ length: BATCH }, (_, i) => ({ i, prompt: item(kind, seed, i).prompt }));
}

export function speedCheck(kind: string, seed: number, i: number, answer: string) {
  const it = item(kind, seed, i);
  const res = checkAnswer(it, answer)!;
  return { correct: res.correct, expected: (it.answer as string[])[0] };
}

export function speedBest(kind: string): number | null {
  const row = db.prepare('SELECT MIN(seconds) AS s FROM speed_runs WHERE kind = ? AND count = ? AND correct = count').get(kind, BATCH) as { s: number | null };
  return row.s;
}

/** Grade a whole run from the seed (the client's own marks are not trusted) and store it. */
export function speedResult(kind: string, seed: number, answers: string[], seconds: number) {
  const results = answers.slice(0, BATCH).map((a, i) => speedCheck(kind, seed, i, String(a ?? '')));
  const correct = results.filter((x) => x.correct).length;
  const prevBest = speedBest(kind);
  if (answers.length >= BATCH) db.prepare('INSERT INTO speed_runs (kind, count, correct, seconds) VALUES (?, ?, ?, ?)').run(kind, BATCH, correct, Math.round(seconds));
  const perfect = correct === BATCH;
  return { correct, count: BATCH, seconds: Math.round(seconds), target: SPEED_KINDS[kind].target, results, best: speedBest(kind), newBest: perfect && (prevBest == null || seconds < prevBest) };
}

export function speedKinds() {
  return Object.entries(SPEED_KINDS).map(([id, k]) => ({ id, title: k.title, target: k.target, best: speedBest(id) }));
}
