// Answer checking for auto-graded items.
import type { PracticeItem, AnswerKind } from './types.js';
import { expand6 } from './ipv6.js';

const portName = (s: string) =>
  s.trim().toLowerCase()
    .replace(/^fastethernet/, 'fa').replace(/^gigabitethernet/, 'gi').replace(/^tengigabitethernet/, 'te')
    .replace(/^f(?=\d)/, 'fa').replace(/^g(?=\d)/, 'gi');

export function normalize(kind: AnswerKind | undefined, v: string): string {
  const s = v.trim();
  switch (kind) {
    case 'ip':
      return s.replace(/\/\d+$/, '').split('.').map((o) => String(Number(o))).join('.');
    case 'number':
      return String(Number(s.replace(/[, ]/g, '')));
    case 'prefix':
      return String(Number(s.replace(/^\//, '')));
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

export interface CheckResult {
  correct: boolean;
  expected: string; // human-readable right answer
}

/** mcq: answer is the chosen option index. short: free text compared per kind. */
export function checkAnswer(item: PracticeItem, answer: string | number): CheckResult | null {
  if (item.type === 'mcq') {
    const idx = typeof answer === 'number' ? answer : Number(answer);
    return { correct: idx === item.answer, expected: item.options![item.answer as number] };
  }
  if (item.type === 'short') {
    const accepted = (Array.isArray(item.answer) ? item.answer : [String(item.answer)]).map(String);
    const got = normalize(item.kind, String(answer));
    return { correct: accepted.some((a) => normalize(item.kind, a) === got), expected: accepted[0] };
  }
  return null; // free and lab items are graded elsewhere
}
