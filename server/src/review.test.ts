import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schedule, accuracy, isDue, LADDER } from './review.js';

const fresh = { recent: [], attempts: 0, intervalDays: 0 };
const now = Date.parse('2027-01-01T00:00:00Z');

test('correct answers climb the ladder and stop at the top', () => {
  let s = schedule(fresh, 'correct', now);
  assert.equal(s.intervalDays, 1);
  for (const want of LADDER.slice(1)) {
    s = schedule(s, 'correct', now);
    assert.equal(s.intervalDays, want);
  }
  assert.equal(schedule(s, 'correct', now).intervalDays, 60);
  assert.equal(s.dueAt, new Date(now + 60 * 86_400_000).toISOString());
});

test('wrong resets, partial holds', () => {
  const s = { recent: [], attempts: 3, intervalDays: 21 };
  assert.equal(schedule(s, 'wrong', now).intervalDays, 1);
  assert.equal(schedule(s, 'partial', now).intervalDays, 21);
  assert.equal(schedule(fresh, 'partial', now).intervalDays, 1);
});

test('recent keeps the last six outcomes', () => {
  let s: any = fresh;
  for (let i = 0; i < 8; i++) s = schedule(s, i % 2 ? 'wrong' : 'correct', now);
  assert.equal(s.recent.length, 6);
  assert.equal(s.attempts, 8);
});

test('accuracy and due', () => {
  assert.equal(accuracy([]), undefined);
  assert.equal(accuracy(['correct', 'partial', 'wrong', 'correct']), 0.625);
  assert.equal(isDue({ dueAt: '2026-12-31T00:00:00Z' }, now), true);
  assert.equal(isDue({ dueAt: undefined }, now), false);
});
