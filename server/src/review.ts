import type { Concept, Outcome } from './types.js';

// Leitner-style ladder: a right answer moves a concept one step out, a wrong one sends it back to the start.
export const LADDER = [1, 3, 7, 21, 60];
const DAY = 86_400_000;

export interface ReviewState {
  recent: Outcome[];
  attempts: number;
  intervalDays: number;
  dueAt?: string;
}

/** The review state after one graded answer. */
export function schedule(prev: ReviewState, outcome: Outcome, now = Date.now()): ReviewState {
  const step = LADDER.indexOf(prev.intervalDays);
  let interval: number;
  if (outcome === 'correct') interval = prev.attempts === 0 ? LADDER[0] : LADDER[Math.min(LADDER.length - 1, step + 1)];
  else if (outcome === 'partial') interval = prev.intervalDays > 0 ? prev.intervalDays : LADDER[0];
  else interval = LADDER[0];
  return {
    recent: [...prev.recent, outcome].slice(-6),
    attempts: prev.attempts + 1,
    intervalDays: interval,
    dueAt: new Date(now + interval * DAY).toISOString(),
  };
}

/** Share of recent answers that were right (partial counts half), or undefined with no answers yet. */
export function accuracy(recent: Outcome[]): number | undefined {
  if (!recent.length) return undefined;
  return recent.reduce((s, o) => s + (o === 'correct' ? 1 : o === 'partial' ? 0.5 : 0), 0) / recent.length;
}

export function isDue(c: Pick<Concept, 'dueAt'>, now = Date.now()) {
  return !!c.dueAt && Date.parse(c.dueAt) <= now;
}
