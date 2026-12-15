import { trackInfo, getTrack } from '../tracks';
import { useEffect, useState } from 'react';
import { api, type CourseChapter, type CourseModule, type ExamSummary, type SessionInfo, type StudyProfile } from '../api';
import type { PaneState } from '../types';
import type { View } from '../App';
import { Readiness } from './Readiness';
import { GoalsPanel } from './Goals';
import { useTutor, userKey } from '../me';

const DAY = 86_400_000;
const readKey = (m: string) => userKey(`labpane:read:${m}`);
const fmtDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** The module to continue: the latest one worked on that isn't mastered, else the first unmastered one in course order. */
export function continueModule(chapters: CourseChapter[], sessions: SessionInfo[]) {
  const all = chapters.flatMap((c) => c.modules).filter((m) => !m.optional);
  const recent = [...sessions].filter((s) => s.module).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  // Only modules the learner actually worked in (answered or read), not ones they just peeked at.
  const worked = (m: CourseModule) => m.stats.attempts > 0 || !!localStorage.getItem(readKey(m.id));
  const fromRecent = recent.map((s) => all.find((m) => m.id === s.module)).find((m) => m && worked(m) && !m.stats.mastered);
  const cur = fromRecent ?? all.find((m) => !m.stats.mastered);
  const i = cur ? all.indexOf(cur) : -1;
  return { cur, next: i >= 0 ? all.slice(i + 1, i + 3) : [], all };
}

function stepFor(m: CourseModule): { label: string; sub: string; tab: PaneState['activeTab'] } {
  const st = m.stats;
  if (!localStorage.getItem(readKey(m.id)) && !st.attempts) return { label: 'Read the lesson', sub: 'About 3 minutes, then practice', tab: 'read' };
  const done = Math.min(st.done, st.target);
  if (done >= st.target) return { label: 'Keep practicing to master it', sub: `${done}/${st.target} done · aim for 85% on your recent answers`, tab: 'practice' };
  const lvl = st.levels?.find((l) => l.level === st.level);
  return { label: done ? 'Continue practicing' : 'Start practicing', sub: `${done}/${st.target} done${lvl ? ` · level ${lvl.level}, ${lvl.name.toLowerCase()}` : ''}`, tab: 'practice' };
}

export function Home(props: {
  chapters: CourseChapter[];
  sessions: SessionInfo[];
  cardsDue: number;
  dailyDue: number;
  onOpenModule: (m: CourseModule, tab?: PaneState['activeTab']) => void;
  onShow: (v: Exclude<View, 'session'>) => void;
  onFree?: () => void;
}) {
  const { chapters, sessions, cardsDue, dailyDue, onOpenModule, onShow, onFree } = props;
  const [profile, setProfile] = useState<StudyProfile | null>(null);
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [editDate, setEditDate] = useState(false);
  useEffect(() => {
    api.profile().then(setProfile).catch(() => setProfile({ examDate: '', experience: 'some' }));
    api.exams().then(setExams).catch(() => {});
  }, []);
  const save = async (p: Partial<StudyProfile>) => setProfile(await api.saveProfile(p));

  const { cur, next, all } = continueModule(chapters, sessions);
  const step = cur && stepFor(cur);
  const mastered = all.filter((m) => m.stats.mastered).length;
  const days = profile?.examDate ? Math.ceil((new Date(`${profile.examDate}T09:00:00`).getTime() - Date.now()) / DAY) : null;
  const lastExam = exams.find((e) => e.finishedAt && e.score !== undefined);

  if (!profile || !chapters.length) return <div className="home"><p className="muted">Loading…</p></div>;
  if (!profile.experience) return <Welcome onDone={save} />;

  return (
    <div className="home">
      <div className="home-head">
        <div>
          <div className="eyebrow">{trackInfo().exam}</div>
          <h2>{days === null ? `Your ${trackInfo().name} study` : days > 0 ? `${days} days to your exam` : days === 0 ? 'Exam day. Good luck!' : 'Exam date has passed'}</h2>
          <div className="muted small">
            {mastered}/{all.length} modules mastered
            {profile.examDate && ` · exam ${fmtDate(profile.examDate)}`}
            {' · '}
            <button className="linklike" onClick={() => setEditDate(!editDate)}>
              {profile.examDate ? 'change date' : 'set your exam date'}
            </button>
          </div>
          {editDate && (
            <div className="home-date">
              <input type="date" defaultValue={profile.examDate} onChange={(e) => e.target.value && save({ examDate: e.target.value })} />
              <button className="btn small ghost" onClick={() => (save({ examDate: '' }), setEditDate(false))}>
                Not booked yet
              </button>
              <button className="btn small" onClick={() => setEditDate(false)}>
                Done
              </button>
            </div>
          )}
        </div>
      </div>

      {cur && step ? (
        <button className="continue-card" onClick={() => onOpenModule(cur, step.tab)}>
          <span className="cc-label">Continue</span>
          <span className="cc-module">{cur.title}</span>
          <span className="cc-step">
            {step.label}
            <span className="muted"> · {step.sub}</span>
          </span>
          <span className="cc-bar">
            <span style={{ width: `${Math.round((Math.min(cur.stats.done, cur.stats.target) / Math.max(1, cur.stats.target)) * 100)}%` }} />
          </span>
          <span className="cc-go">{step.tab === 'read' ? 'Start reading →' : 'Practice →'}</span>
        </button>
      ) : (
        <div className="continue-card done">Every module is mastered. Take a full mock exam to check you are ready.</div>
      )}
      {next.length > 0 && (
        <div className="home-next muted small">
          Next up:{' '}
          {next.map((m, i) => (
            <span key={m.id}>
              {i > 0 && ', '}
              <button className="linklike" onClick={() => onOpenModule(m)}>
                {m.title}
              </button>
            </span>
          ))}
        </div>
      )}

      <GoalsPanel byId={new Map(all.map((m) => [m.id, m]))} onOpenModule={(m) => onOpenModule(m)} onRecord={() => onShow('record')} refreshKey={all.reduce((a, m) => a + m.stats.attempts, 0)} />

      <h3 className="home-h">Every day</h3>
      <div className="home-tools">
        <button className="home-tool" onClick={() => onShow('daily')}>
          <b>☀ Today's practice</b>
          <span>{dailyDue > 0 ? `${dailyDue} reviews due, plus a few new items` : 'About 15 minutes of mixed items, new and review'}</span>
        </button>
        <button className="home-tool" onClick={() => onShow('cards')}>
          <b>🃏 Flashcards</b>
          <span>{cardsDue > 0 ? `${cardsDue} cards for today · about ${Math.max(1, Math.round(cardsDue / 4))} min` : 'All done for today'}</span>
        </button>
        {getTrack() === 'ccna' && (
          <button className="home-tool" onClick={() => onShow('speed')}>
            <b>⚡ Speed drills</b>
            <span>Subnetting and number drills against the clock</span>
          </button>
        )}
        <button className="home-tool" onClick={() => onShow('exam')}>
          <b>⏱ Mock exam</b>
          <span>{lastExam ? `Last: ${Math.round((lastExam.score ?? 0) * 100)}% on ${lastExam.size} questions` : 'Not taken yet · 20, 50 or 100 questions'}</span>
        </button>
        {onFree && (
        <button className="home-tool" onClick={onFree}>
          <b>💬 Ask the tutor</b>
          <span>Anything, outside a module</span>
        </button>
        )}
      </div>

      <h3 className="home-h">Exam readiness</h3>
      <Readiness quietWhenEmpty onExam={() => onShow('exam')} />
    </div>
  );
}

/** First run: two questions, then Home. */
function Welcome({ onDone }: { onDone: (p: Partial<StudyProfile>) => void }) {
  const tutor = useTutor();
  const [date, setDate] = useState('');
  const [exp, setExp] = useState<StudyProfile['experience']>('');
  const choices: { id: StudyProfile['experience']; label: string; note: string }[] = [
    { id: 'new', label: 'New to networking', note: 'Start at the beginning; every module goes from easy to hard.' },
    { id: 'some', label: 'I know some basics', note: 'Same path; skim the lessons you already know.' },
    { id: 'working', label: 'I work in networking', note: 'You can skip easy levels: tap a higher level on any Practice tab.' },
  ];
  return (
    <div className="home welcome-home">
      <div className="eyebrow">Welcome to Labpane</div>
      <h2>Let's set up your {trackInfo().name} study</h2>
      <p className="muted">
        Each module is short: <b>read</b> a 3-minute lesson{tutor ? <>, <b>talk it over</b> with the tutor if you like,</> : ','} then <b>practice</b> from easy to hard, with labs that run right in your browser.
      </p>
      <label className="wf">
        <span>When is your exam?</span>
        <span className="wf-row">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <span className="muted small">Leave empty if you haven't booked it.</span>
        </span>
      </label>
      <div className="wf">
        <span>How much networking do you know?</span>
        <div className="wf-choices">
          {choices.map((c) => (
            <button key={c.id} className={`wf-choice ${exp === c.id ? 'on' : ''}`} onClick={() => setExp(c.id)} aria-pressed={exp === c.id}>
              <b>{c.label}</b>
              <span>{c.note}</span>
            </button>
          ))}
        </div>
      </div>
      <button className="btn primary" disabled={!exp} onClick={() => onDone({ examDate: date, experience: exp })}>
        Start studying →
      </button>
    </div>
  );
}
