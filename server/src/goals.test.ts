import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.LABPANE_DATA = mkdtempSync(path.join(tmpdir(), 'lp-goals-'));
const { streakOf, goals, saveGoalSettings, studyCalendar } = await import('./practice/goals.js');
const { saveStudyProfile } = await import('./settings.js');
const { db } = await import('./db.js');

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-13T12:00:00Z');
const d = (k: number) => new Date(NOW - k * DAY).toISOString().slice(0, 10);

test('streak: freezes earned every 7 days cover a missed day; today never breaks it', () => {
  const act = new Map<string, number>();
  for (let k = 20; k >= 1; k--) if (k !== 10) act.set(d(k), 5); // 10 days, miss, 9 days, nothing yet today
  const s = streakOf(act, NOW);
  assert.equal(s.frozen.length, 1);
  assert.equal(s.streak, 19);
  const two = new Map([[d(3), 1], [d(1), 1]]); // gap without a freeze
  assert.equal(streakOf(two, NOW).streak, 1);
  assert.equal(streakOf(new Map(), NOW).streak, 0);
});

test('goals: daily goal, milestones, weekly plan from the exam date, calendar', () => {
  saveStudyProfile({ examDate: '2027-03-01' });
  assert.throws(() => saveGoalSettings({ dailyGoal: 2 }));
  saveGoalSettings({ dailyGoal: 10, reminder: '19:30', studyDays: [1, 2, 3, 4, 5] });
  const ins = db.prepare('INSERT INTO practice_attempts (track, module, item_id, answer, correct) VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < 12; i++) ins.run('ccna', 'ch04-access', `ch04-access/x${i}`, 'a', 1);
  ins.run('ccna', 'ch04-access', 'ch04-access/lab1', 'checks passed', 1);
  const g = goals('ccna');
  assert.equal(g.today, 13);
  assert.ok(g.goalMet);
  assert.equal(g.streak, 1);
  const byId = Object.fromEntries(g.milestones.map((m) => [m.id, m]));
  assert.ok(byId.first.done && byId.lab1.done && byId.goal1.done);
  assert.ok(!byId.right100.done && byId.right100.progress === '13/100');
  assert.ok(g.plan.week.length >= 1 && g.plan.perWeek >= 1);
  assert.equal(g.plan.thisWeek.length, 7);
  assert.equal(g.plan.weeklyTarget, 50);
  const ics = studyCalendar('http://x/');
  assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR/);
  assert.match(ics, /T193000/);
});
