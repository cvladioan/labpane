// Goals and the weekly plan: a daily goal, a streak that survives a missed day (freezes are earned
// every 7 days), milestones, and this week's modules worked out from the exam date.
// Everything is derived from the practice and flashcard logs, so nothing can drift out of step.
import { db } from '../db.js';
import { get, set, studyProfile } from '../settings.js';
import { loadCourse } from './course.js';
import { moduleStats } from './engine.js';
import './flashcards.js'; // creates flashcard_log
import './exam.js'; // creates exams

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export interface GoalSettings {
  dailyGoal: number; // answers (practice items + flashcards) a day
  reminder: string; // 'HH:MM' local time, '' = off
  studyDays: number[]; // 0 = Sunday .. 6 = Saturday
}
export function goalSettings(): GoalSettings {
  const days = get('goals.studyDays');
  return {
    dailyGoal: Number(get('goals.daily') ?? 20) || 20,
    reminder: get('goals.reminder') ?? '',
    studyDays: days ? days.split(',').filter(Boolean).map(Number) : [1, 2, 3, 4, 5, 6, 0],
  };
}
export function saveGoalSettings(p: Partial<GoalSettings>): GoalSettings {
  if (p.dailyGoal !== undefined) {
    if (!Number.isInteger(p.dailyGoal) || p.dailyGoal < 5 || p.dailyGoal > 200) throw new Error('dailyGoal must be 5 to 200');
    set('goals.daily', String(p.dailyGoal));
  }
  if (p.reminder !== undefined) {
    if (p.reminder !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.reminder)) throw new Error('reminder must be HH:MM or empty');
    set('goals.reminder', p.reminder);
  }
  if (p.studyDays !== undefined) {
    if (!Array.isArray(p.studyDays) || !p.studyDays.length || p.studyDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new Error('studyDays must be weekdays 0-6');
    set('goals.studyDays', [...new Set(p.studyDays)].sort().join(','));
  }
  return goalSettings();
}

/** Answers per UTC day: practice attempts plus flashcard reviews. */
function activity(): Map<string, number> {
  const rows = db
    .prepare(
      `SELECT d, SUM(n) AS n FROM (
         SELECT substr(created_at,1,10) AS d, COUNT(*) AS n FROM practice_attempts GROUP BY d
         UNION ALL SELECT substr(created_at,1,10) AS d, COUNT(*) AS n FROM flashcard_log GROUP BY d
       ) GROUP BY d`,
    )
    .all() as { d: string; n: number }[];
  return new Map(rows.map((r) => [r.d, r.n]));
}

/**
 * Streak over days with any activity. Every 7 days in a row earn a freeze (at most 2 held); a missed day
 * spends one instead of breaking the streak. Today never breaks it: there is still time.
 */
export function streakOf(act: Map<string, number>, now = Date.now()) {
  const days = [...act.keys()].sort();
  let streak = 0;
  let best = 0;
  let freezes = 0;
  const frozen: string[] = [];
  if (!days.length) return { streak, best, freezes, frozen };
  const today = iso(now);
  for (let t = Date.parse(`${days[0]}T00:00:00Z`); iso(t) <= today; t += DAY) {
    const d = iso(t);
    if (act.get(d)) {
      streak++;
      if (streak % 7 === 0) freezes = Math.min(2, freezes + 1);
    } else if (d === today) {
      // undecided
    } else if (freezes > 0 && streak > 0) {
      freezes--;
      frozen.push(d);
    } else streak = 0;
    best = Math.max(best, streak);
  }
  return { streak, best, freezes, frozen: frozen.slice(-5) };
}

export interface Milestone {
  id: string;
  title: string;
  about: string;
  done: boolean;
  progress?: string; // "37/100"
}

function milestones(track: string, act: Map<string, number>, best: number, mastered: number): Milestone[] {
  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const answers = one('SELECT COUNT(*) AS n FROM practice_attempts');
  const right = one('SELECT COUNT(*) AS n FROM practice_attempts WHERE correct = 1');
  const labs = one("SELECT COUNT(DISTINCT item_id) AS n FROM practice_attempts WHERE correct = 1 AND answer = 'checks passed'");
  const cards = one('SELECT COUNT(*) AS n FROM flashcard_log');
  const exams = db.prepare('SELECT result FROM exams WHERE finished_at IS NOT NULL AND track = ?').all(track) as { result: string }[];
  const scores = exams.map((e) => {
    try {
      return Number(JSON.parse(e.result).score) || 0;
    } catch {
      return 0;
    }
  });
  const goalDays = [...act.values()].filter((n) => n >= goalSettings().dailyGoal).length;
  const m = (id: string, title: string, about: string, have: number, need: number): Milestone => ({ id, title, about, done: have >= need, progress: need > 1 ? `${Math.min(have, need)}/${need}` : undefined });
  return [
    m('first', 'First answer', 'Answer your first practice item', answers, 1),
    m('lab1', 'Hands on', 'Pass your first lab task', labs, 1),
    m('right100', 'Hundred right', 'Get 100 practice items right', right, 100),
    m('goal1', 'Goal met', 'Reach your daily goal once', goalDays, 1),
    m('streak7', 'One week', 'A 7-day streak (earns a freeze)', best, 7),
    m('cards200', 'Card shark', 'Review 200 flashcards', cards, 200),
    m('lab10', 'Lab regular', 'Pass 10 different lab tasks', labs, 10),
    m('mastered1', 'First module mastered', 'Every item done, 85% on recent answers, and still right 3 days later', mastered, 1),
    m('exam1', 'Dry run', 'Finish a mock exam', scores.length, 1),
    m('right1000', 'Thousand right', 'Get 1,000 practice items right', right, 1000),
    m('lab40', 'Lab rat', 'Pass 40 different lab tasks', labs, 40),
    m('streak30', 'One month', 'A 30-day streak', best, 30),
    m('exam85', 'Exam ready', 'Score 85% or more on a mock exam', scores.some((s) => s >= 0.85) ? 1 : 0, 1),
    m('mastered10', 'Ten modules', 'Master 10 modules', mastered, 10),
    m('masteredAll', 'Course done', 'Master every module', mastered, Math.max(1, coreModules(track).length)),
  ];
}

const coreModules = (track: string) => (loadCourse(track)?.chapters ?? []).flatMap((c) => c.modules.filter((m) => !m.optional).map((m) => ({ ...m, chapter: c.title })));

/** This week's slice of the course: unmastered modules in order, enough per week to finish before the exam. */
export function weekPlan(track: string, now = Date.now()) {
  const profile = studyProfile(track);
  const s = goalSettings();
  const mods = coreModules(track).map((m) => ({ m, st: moduleStats(m) }));
  const left = mods.filter((x) => !x.st.mastered);
  const examAt = profile.examDate ? Date.parse(`${profile.examDate}T09:00:00Z`) : NaN;
  // Leave the last two weeks for mock exams and review when there is room.
  const daysLeft = Number.isFinite(examAt) ? Math.ceil((examAt - now) / DAY) : null;
  const studyWeeks = daysLeft === null ? null : Math.max(1, (daysLeft > 35 ? daysLeft - 14 : daysLeft) / 7);
  const perWeek = studyWeeks === null ? 3 : Math.max(1, Math.ceil(left.length / studyWeeks));
  const week = left.slice(0, perWeek).map((x) => ({
    id: x.m.id,
    title: x.m.title,
    chapter: x.m.chapter,
    done: Math.min(x.st.done, x.st.target),
    target: x.st.target,
    started: x.st.attempts > 0,
  }));
  // Monday-start week (UTC), what was done so far.
  const d = new Date(now);
  const monday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * DAY;
  const act = activity();
  const thisWeek = Array.from({ length: 7 }, (_, k) => {
    const day = iso(monday + k * DAY);
    return { date: day, answers: act.get(day) ?? 0, study: s.studyDays.includes(new Date(monday + k * DAY).getUTCDay()) };
  });
  const weeklyTarget = s.dailyGoal * thisWeek.filter((x) => x.study).length;
  const phase =
    daysLeft === null ? 'no-date' : daysLeft <= 0 ? 'done' : left.length === 0 || (daysLeft <= 14 && daysLeft > 0) ? 'review' : 'learn';
  return {
    examDate: profile.examDate,
    daysLeft,
    modulesLeft: left.length,
    perWeek,
    phase,
    week,
    thisWeek,
    weeklyTarget,
    weeklyDone: thisWeek.reduce((a, x) => a + x.answers, 0),
    review: phase === 'review' ? 'Last two weeks: one mock exam every other day, then fix the weakest area it shows.' : undefined,
  };
}

export function goals(track: string, now = Date.now()) {
  const act = activity();
  const s = goalSettings();
  const st = streakOf(act, now);
  const today = act.get(iso(now)) ?? 0;
  const mastered = coreModules(track).filter((m) => moduleStats(m).mastered).length;
  return {
    settings: s,
    today,
    goalMet: today >= s.dailyGoal,
    ...st,
    milestones: milestones(track, act, st.best, mastered),
    plan: weekPlan(track, now),
  };
}

/** An iCalendar file with a weekly study session on each study day at the reminder time (or 19:00). */
export function studyCalendar(baseUrl: string) {
  const s = goalSettings();
  const [hh, mm] = (s.reminder || '19:00').split(':');
  const by = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const start = new Date();
  start.setDate(start.getDate() + 1);
  const ymd = `${start.getFullYear()}${String(start.getMonth() + 1).padStart(2, '0')}${String(start.getDate()).padStart(2, '0')}`;
  const minutes = Math.max(15, Math.round(s.dailyGoal * 0.75));
  const end = new Date(2000, 0, 1, Number(hh), Number(mm) + minutes);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Labpane//Study plan//EN',
    'BEGIN:VEVENT',
    `UID:labpane-study-${stamp}@labpane`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${ymd}T${hh}${mm}00`,
    `DTEND:${ymd}T${String(end.getHours()).padStart(2, '0')}${String(end.getMinutes()).padStart(2, '0')}00`,
    `RRULE:FREQ=WEEKLY;BYDAY=${s.studyDays.map((d) => by[d]).join(',')}`,
    'SUMMARY:CCNA study (Labpane)',
    `DESCRIPTION:Daily goal: ${s.dailyGoal} answers. Open ${baseUrl}`,
    `URL:${baseUrl}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Time for CCNA practice',
    'TRIGGER:-PT5M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
