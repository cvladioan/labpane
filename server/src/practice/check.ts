// Answer checking for auto-graded items.
import type { PracticeItem, AnswerKind } from './types.js';
import { expand6 } from './ipv6.js';
import { kubectlKey } from './kubectl.js';

const portName = (s: string) =>
  s.trim().toLowerCase()
    .replace(/^fastethernet/, 'fa').replace(/^gigabitethernet/, 'gi').replace(/^tengigabitethernet/, 'te')
    .replace(/^f(?=\d)/, 'fa').replace(/^g(?=\d)/, 'gi');

export function normalize(kind: AnswerKind | undefined, v: string): string {
  const s = v.trim();
  switch (kind) {
    case 'kubectl':
      return kubectlKey(s);
    case 'ip':
      return s.replace(/\/\d+$/, '').split('.').map((o) => String(Number(o))).join('.');
    case 'number':
      return String(Number(s.replace(/[, ]/g, '')));
    case 'prefix': {
      // "/24" or "24" -> "24"; anything else (e.g. "172.16.0.0/22") is compared as written.
      const m = s.match(/^\/?(\d{1,3})$/);
      return m ? String(Number(m[1])) : s.toLowerCase().replace(/\s+/g, '');
    }
    case 'ipv6':
      return expand6(s) ?? s.toLowerCase();
    case 'mac':
      return s.toLowerCase().replace(/[^0-9a-f]/g, '');
    case 'list': {
      const parts = s.split(/[\s,;]+/).filter(Boolean).map(portName);
      if (!parts.length || (parts.length === 1 && ['none', 'nowhere', '-', 'drop', 'dropped'].includes(parts[0]))) return 'none';
      return [...new Set(parts)].sort().join(',');
    }
    default:
      return s.toLowerCase().replace(/\s+/g, ' ').replace(/[.!]$/, '');
  }
}

// IOS-style commands: accept unique-prefix abbreviations ("sh ip int br") and
// interface name variants ("gi0/1", "g 0/1", "GigabitEthernet0/1").
const IOS_VERBS = new Set([
  'show', 'interface', 'switchport', 'ip', 'ipv6', 'router', 'no', 'network', 'spanning-tree', 'channel-group',
  'vlan', 'access-list', 'line', 'enable', 'username', 'service', 'logging', 'ntp', 'snmp-server', 'crypto',
  'transport', 'login', 'hostname', 'banner', 'description', 'shutdown', 'standby', 'vrrp', 'errdisable', 'debug',
  'copy', 'clock', 'cdp', 'lldp', 'passive-interface', 'default-information', 'auto-cost', 'redistribute', 'ping',
  'traceroute', 'speed', 'duplex', 'port-channel', 'access-class', 'encapsulation', 'wlan', 'aaa', 'radius', 'tacacs', 'exec-timeout', 'password',
  'clear', 'write', 'reload', 'terminal', 'storm-control', 'monitor', 'port-security', 'maximum-paths', 'distance',
]);
const IF_TYPES: [string, string][] = [
  ['tengigabitethernet', 'te'], ['gigabitethernet', 'g'], ['fastethernet', 'f'], ['ethernet', 'e'],
  ['serial', 's'], ['loopback', 'l'], ['port-channel', 'po'], ['tunnel', 'tu'], ['vlan', 'v'],
];
function canonIf(name: string): string | null {
  for (const [full, min] of IF_TYPES) if (name.startsWith(min) && full.startsWith(name)) return full;
  return null;
}
export function cmdTokens(s: string): string[] {
  const merged = s.trim().toLowerCase().replace(/\s+/g, ' ')
    // "gi 0/1", "gi0/1", "vlan 10" -> canonical full interface name + number
    .replace(/\b([a-z-]+) ?(\d+(?:\/\d+)*(?:\.\d+)?)(?![\d.\/])/g, (m, t, n) => {
      const full = canonIf(t);
      return full ? full + n : m;
    });
  return merged.split(' ').filter(Boolean);
}
export function commandMatch(expected: string, got: string): boolean {
  const e = cmdTokens(expected);
  const g = cmdTokens(got);
  if (!e.length || !IOS_VERBS.has(e[0]) || e.length !== g.length) return false;
  return e.every((et, i) => {
    const gt = g[i];
    if (gt === et) return true;
    // abbreviation: at least 2 letters, letters only, a prefix of the keyword
    // either side may be abbreviated (the stored answer can be short, e.g. "adj")
    return /^[a-z][a-z-]+$/.test(et) && gt.length >= 2 && /^[a-z-]+$/.test(gt) && (et.startsWith(gt) || gt.startsWith(et));
  });
}

export interface CheckResult {
  correct: boolean;
  expected: string; // human-readable right answer
}

const idxList = (a: string | number) =>
  String(a)
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x !== '')
    .map(Number);

/** The learner's answer in words, for the result card and the exam review. */
export function answerText(item: PracticeItem, answer: string | number): string {
  if (item.type === 'mcq') return item.options?.[Number(answer)] ?? String(answer);
  if (item.type === 'multi') return idxList(answer).map((i) => item.options?.[i] ?? '?').join(' + ');
  if (item.type === 'match') return idxList(answer).map((i, k) => `${item.lefts?.[k]} → ${item.options?.[i] ?? '?'}`).join('; ');
  if (item.type === 'order') return idxList(answer).map((i) => item.options?.[i] ?? '?').join(' → ');
  return String(answer);
}
/** The right answer in words. */
export function expectedText(item: PracticeItem): string {
  if (item.type === 'mcq') return item.options![item.answer as number];
  if (item.type === 'multi') return (item.answer as number[]).map((i) => item.options![i]).join(' + ');
  if (item.type === 'match') return (item.answer as number[]).map((i, k) => `${item.lefts![k]} → ${item.options![i]}`).join('; ');
  if (item.type === 'order') return (item.answer as number[]).map((i) => item.options![i]).join(' → ');
  return String([item.answer].flat()[0]);
}

/** mcq: answer is the chosen option index. multi: "0,2". match: "2,0,1" (option index per left). short: free text compared per kind. */
export function checkAnswer(item: PracticeItem, answer: string | number): CheckResult | null {
  if (item.type === 'multi') {
    const got = [...new Set(idxList(answer))].sort((a, b) => a - b);
    const want = [...(item.answer as number[])].sort((a, b) => a - b);
    return { correct: got.length === want.length && got.every((x, i) => x === want[i]), expected: expectedText(item) };
  }
  if (item.type === 'order') {
    const got = idxList(answer);
    const want = item.answer as number[];
    const placed = got.filter((x, i) => x === want[i]).length;
    return { correct: got.length === want.length && placed === want.length, expected: expectedText(item) };
  }
  if (item.type === 'match') {
    const got = idxList(answer);
    const want = item.answer as number[];
    return { correct: got.length === want.length && got.every((x, i) => x === want[i]), expected: expectedText(item) };
  }
  if (item.type === 'mcq') {
    const idx = typeof answer === 'number' ? answer : Number(answer);
    return { correct: idx === item.answer, expected: item.options![item.answer as number] };
  }
  if (item.type === 'short') {
    const accepted = (Array.isArray(item.answer) ? item.answer : [String(item.answer)]).map(String);
    const got = normalize(item.kind, String(answer));
    const text = !item.kind || item.kind === 'text';
    const correct = accepted.some(
      (a) => normalize(item.kind, a) === got || (text && commandMatch(String(a), String(answer))),
    );
    return { correct, expected: accepted[0] };
  }
  return null; // free and lab items are graded elsewhere
}
