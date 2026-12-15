// Tutor settings the learner can change in the app: which Claude model the tutor runs on and how hard it thinks.
// Stored in the database; the LABPANE_MODEL / LABPANE_EFFORT environment variables are only the defaults.
import { db } from './db.js';

db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);

/** Model aliases Claude Code resolves to the newest model of each family. '' = Claude Code's own default. */
export const MODELS = [
  { id: '', label: 'Default', note: 'Whatever Claude Code picks for your plan' },
  { id: 'opus', label: 'Opus', note: 'Most capable, slowest, uses the most of your plan' },
  { id: 'sonnet', label: 'Sonnet', note: 'Fast and strong: a good everyday tutor' },
  { id: 'haiku', label: 'Haiku', note: 'Fastest and lightest: fine for quick drills' },
] as const;
export const EFFORTS = ['', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
/** Out of the box the tutor runs on Sonnet at low effort: replies in a few seconds instead of 15-30 s. */
export const DEFAULT_MODEL = 'sonnet';
export const DEFAULT_EFFORT = 'low';
export type Effort = Exclude<(typeof EFFORTS)[number], ''>;

export interface TutorSettings {
  model: string;
  effort: string;
  classmate: boolean; // Sam, the AI classmate, joins discussions
}

export const get = (k: string) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(k) as { value: string } | undefined)?.value;
export const set = (k: string, v: string) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);

export function tutorSettings(): TutorSettings {
  return { model: get('tutor.model') ?? process.env.LABPANE_MODEL ?? DEFAULT_MODEL, effort: get('tutor.effort') ?? process.env.LABPANE_EFFORT ?? DEFAULT_EFFORT, classmate: (get('tutor.classmate') ?? '1') === '1' };
}

export function saveTutorSettings(s: Partial<TutorSettings>): TutorSettings {
  if (s.model !== undefined) {
    if (!MODELS.some((m) => m.id === s.model)) throw new Error(`Unknown model ${s.model}`);
    set('tutor.model', s.model);
  }
  if (s.effort !== undefined) {
    if (!(EFFORTS as readonly string[]).includes(s.effort)) throw new Error(`Unknown effort ${s.effort}`);
    set('tutor.effort', s.effort);
  }
  if (s.classmate !== undefined) set('tutor.classmate', s.classmate ? '1' : '0');
  return tutorSettings();
}

/** The learner's study profile, set on the welcome screen and editable on Home. */
export interface StudyProfile {
  examDate: string; // YYYY-MM-DD or ''
  experience: '' | 'new' | 'some' | 'working'; // '' = not answered yet (shows the welcome)
}
export const EXPERIENCE = ['', 'new', 'some', 'working'] as const;

/** The exam date is per track (CCNA and CKA are booked separately); CCNA keeps the original key. */
const examKey = (track = 'ccna') => (track === 'ccna' ? 'profile.examDate' : `profile.examDate.${track}`);

export function studyProfile(track = 'ccna'): StudyProfile {
  return { examDate: get(examKey(track)) ?? '', experience: (get('profile.experience') as StudyProfile['experience']) ?? '' };
}

export function saveStudyProfile(p: Partial<StudyProfile>, track = 'ccna'): StudyProfile {
  if (p.examDate !== undefined) {
    if (p.examDate !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(p.examDate)) throw new Error('examDate must be YYYY-MM-DD');
    set(examKey(track), p.examDate);
  }
  if (p.experience !== undefined) {
    if (!(EXPERIENCE as readonly string[]).includes(p.experience)) throw new Error(`Unknown experience ${p.experience}`);
    set('profile.experience', p.experience);
  }
  return studyProfile(track);
}
