import { trackInfo } from '../tracks';
import { useEffect, useState } from 'react';
import { api, type CourseModule, type GoalsData, type GoalSettings } from '../api';
import { userKey } from '../me';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayLetter = (iso: string) => DAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()].slice(0, 2);
const todayIso = () => new Date().toISOString().slice(0, 10);

/** Today's goal as a ring: answers today out of the daily goal. */
function Ring({ value, goal }: { value: number; goal: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const f = Math.min(1, value / Math.max(1, goal));
  return (
    <svg className="goal-ring" width="68" height="68" viewBox="0 0 68 68" role="img" aria-label={`${value} of ${goal} answers today`}>
      <circle cx="34" cy="34" r={r} className="ring-bg" />
      <circle cx="34" cy="34" r={r} className={`ring-fg ${f >= 1 ? 'met' : ''}`} strokeDasharray={`${c * f} ${c}`} transform="rotate(-90 34 34)" />
      <text x="34" y="32" textAnchor="middle" className="ring-n">
        {value}
      </text>
      <text x="34" y="46" textAnchor="middle" className="ring-of">
        of {goal}
      </text>
    </svg>
  );
}

/** Home: today's goal, streak with freezes, this week's plan and the next milestones. */
export function GoalsPanel(props: { refreshKey?: unknown; byId: Map<string, CourseModule>; onOpenModule: (m: CourseModule) => void; onRecord?: () => void }) {
  const [g, setG] = useState<GoalsData | null>(null);
  const [edit, setEdit] = useState(false);
  const [allMs, setAllMs] = useState(false);
  const load = () => api.goals().then(setG, () => {});
  useEffect(() => {
    load();
    window.addEventListener('labpane:track', load);
    return () => window.removeEventListener('labpane:track', load);
  }, [props.refreshKey]);
  if (!g) return null;
  const p = g.plan;
  const save = async (s: Partial<GoalSettings>) => {
    await api.saveGoals(s);
    load();
  };
  const done = g.milestones.filter((m) => m.done);
  const next = g.milestones.filter((m) => !m.done);
  const shown = allMs ? g.milestones : next.slice(0, 3);
  return (
    <section className="goals" aria-label="Goals and weekly plan">
      <div className="goals-top">
        <div className="goal-today">
          <Ring value={g.today} goal={g.settings.dailyGoal} />
          <div>
            <b>{g.goalMet ? 'Daily goal met' : `${Math.max(0, g.settings.dailyGoal - g.today)} answers to today's goal`}</b>
            <span className="muted small">Practice items and flashcards both count.</span>
          </div>
        </div>
        <div className="goal-streak" title="Every 7 days in a row earns a freeze (hold up to 2). A freeze covers one missed day.">
          <b>🔥 {g.streak}</b>
          <span className="muted small">
            day streak{g.best > g.streak ? ` · best ${g.best}` : ''}
          </span>
          <span className="freezes" aria-label={`${g.freezes} streak freezes`}>
            {[0, 1].map((k) => (
              <span key={k} className={k < g.freezes ? 'on' : ''}>
                ❄
              </span>
            ))}
            <span className="muted small">{g.freezes ? `${g.freezes} freeze${g.freezes > 1 ? 's' : ''}` : 'freeze at 7 days'}</span>
          </span>
        </div>
        <button className="btn small ghost goal-edit" onClick={() => setEdit(!edit)} aria-expanded={edit}>
          Goal and reminders
        </button>
      </div>
      {edit && <GoalSettingsForm s={g.settings} onSave={save} onClose={() => setEdit(false)} />}

      <div className="week">
        <div className="week-head">
          <h3 className="home-h">This week</h3>
          <span className="muted small">
            {p.weeklyDone}/{p.weeklyTarget} answers
            {p.phase === 'learn' && ` · ${p.modulesLeft} modules left, about ${p.perWeek} a week`}
            {p.phase === 'no-date' && ' · set your exam date for a paced plan'}
          </span>
        </div>
        <div className="week-days" role="list">
          {p.thisWeek.map((d) => (
            <div
              key={d.date}
              role="listitem"
              className={`wd ${d.answers >= g.settings.dailyGoal ? 'met' : d.answers ? 'some' : ''} ${d.study ? '' : 'rest'} ${d.date === todayIso() ? 'today' : ''} ${g.frozen.includes(d.date) ? 'frozen' : ''}`}
              title={`${d.date}: ${d.answers} answers${d.study ? '' : ' (rest day)'}${g.frozen.includes(d.date) ? ' · covered by a freeze' : ''}`}
            >
              <span className="wd-dot">{g.frozen.includes(d.date) ? '❄' : d.answers >= g.settings.dailyGoal ? '✓' : d.answers || ''}</span>
              <span className="wd-n">{dayLetter(d.date)}</span>
            </div>
          ))}
        </div>
        {p.review && <p className="muted small">{p.review}</p>}
        {p.week.length > 0 && (
          <ul className="week-mods">
            {p.week.map((w) => {
              const m = props.byId.get(w.id);
              return (
                <li key={w.id}>
                  <button className="linklike" onClick={() => m && props.onOpenModule(m)}>
                    {w.title}
                  </button>
                  <span className="muted small"> · {w.chapter}</span>
                  <span className="wm-bar" title={`${w.done}/${w.target}`}>
                    <span style={{ width: `${Math.round((w.done / Math.max(1, w.target)) * 100)}%` }} />
                  </span>
                  <span className="muted small">
                    {w.done}/{w.target}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="milestones">
        <div className="week-head">
          <h3 className="home-h">Milestones</h3>
          <span className="muted small">
            {done.length}/{g.milestones.length} earned ·{' '}
            <button className="linklike" onClick={() => setAllMs(!allMs)}>
              {allMs ? 'show next' : 'show all'}
            </button>
            {props.onRecord && (
              <>
                {' · '}
                <button className="linklike" onClick={props.onRecord}>
                  printable study record
                </button>
              </>
            )}
          </span>
        </div>
        <div className="ms-list">
          {shown.map((m) => (
            <div key={m.id} className={`ms ${m.done ? 'done' : ''}`} title={m.about}>
              <span className="ms-icon">{m.done ? '★' : '☆'}</span>
              <span>
                <b>{m.title}</b>
                <span className="muted small">
                  {' '}
                  {m.about}
                  {!m.done && m.progress ? ` · ${m.progress}` : ''}
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function GoalSettingsForm({ s, onSave, onClose }: { s: GoalSettings; onSave: (s: Partial<GoalSettings>) => void; onClose: () => void }) {
  const [perm, setPerm] = useState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  const toggleDay = (d: number) => {
    const next = s.studyDays.includes(d) ? s.studyDays.filter((x) => x !== d) : [...s.studyDays, d];
    if (next.length) onSave({ studyDays: next });
  };
  return (
    <div className="goal-form">
      <label>
        Daily goal
        <select value={s.dailyGoal} onChange={(e) => onSave({ dailyGoal: Number(e.target.value) })}>
          {[10, 15, 20, 30, 40, 60].map((n) => (
            <option key={n} value={n}>
              {n} answers (about {Math.round(n * 0.75)} min)
            </option>
          ))}
        </select>
      </label>
      <div className="gf-days" role="group" aria-label="Study days">
        <span>Study days</span>
        {[1, 2, 3, 4, 5, 6, 0].map((d) => (
          <button key={d} className={`chip ${s.studyDays.includes(d) ? 'on' : ''}`} aria-pressed={s.studyDays.includes(d)} onClick={() => toggleDay(d)}>
            {DAYS[d]}
          </button>
        ))}
      </div>
      <label>
        Reminder
        <input type="time" value={s.reminder} onChange={(e) => onSave({ reminder: e.target.value })} />
        {s.reminder && (
          <button className="btn small ghost" onClick={() => onSave({ reminder: '' })}>
            Off
          </button>
        )}
      </label>
      {s.reminder && (
        <p className="muted small">
          {perm === 'granted' ? (
            'Browser reminder on: while Labpane is open in a tab, it pings you at that time on study days if the goal is not met yet.'
          ) : perm === 'unsupported' ? (
            'This browser has no notifications; use the calendar file below.'
          ) : (
            <>
              <button className="btn small" onClick={() => Notification.requestPermission().then(setPerm)}>
                Allow browser reminders
              </button>{' '}
              They only fire while Labpane is open in a tab.
            </>
          )}{' '}
          For a reminder on your phone, <a href="/api/goals/calendar.ics">add the study plan to your calendar</a> (a weekly event on your study days).
        </p>
      )}
      <button className="btn small" onClick={onClose}>
        Done
      </button>
    </div>
  );
}

/** While the app is open: one notification a day at the reminder time, on study days, if the goal is not met. */
export function useStudyReminder() {
  useEffect(() => {
    if (typeof Notification === 'undefined') return;
    const tick = async () => {
      if (Notification.permission !== 'granted') return;
      const g = await api.goals().catch(() => null);
      if (!g?.settings.reminder || g.goalMet) return;
      const now = new Date();
      if (!g.settings.studyDays.includes(now.getDay())) return;
      const [hh, mm] = g.settings.reminder.split(':').map(Number);
      if (now.getHours() * 60 + now.getMinutes() < hh * 60 + mm) return;
      const key = userKey(`labpane:reminded:${now.toDateString()}`);
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
      new Notification(`Time for ${trackInfo().name} practice`, { body: `${Math.max(0, g.settings.dailyGoal - g.today)} answers to today's goal. Your streak is ${g.streak} days.`, icon: '/favicon.svg' });
    };
    const t = setInterval(tick, 60_000);
    tick();
    return () => clearInterval(t);
  }, []);
}
