import { getTrack } from './tracks';
import type { Me } from './me';
import type { ChatMessage, Concept, IncidentPane, ModuleProgress, PaneState, PracticeItemView, PredictionResult, ServerEvent } from './types';

export interface IncidentInfo {
  id: string;
  title: string;
  level: 'easy' | 'medium' | 'hard';
  minutes: number;
  ticket: string;
  hints: number;
  attempts: number;
  solved: boolean;
  best: number | null;
  stars: number | null;
}

export interface LabInfo {
  id: string;
  meta: { id: string; track: string; title: string; description: string; cli?: string; nodes: Record<string, { kind: string; label?: string; shell: string[] }>; sim?: boolean; topology?: import('./types').Topology };
  nodes: Record<string, string>;
}

export type FlashGrade = 'again' | 'hard' | 'good' | 'easy';
export interface FlashCard {
  id: string;
  module: string;
  moduleTitle: string;
  front: string;
  back: string;
  isNew: boolean;
  reps: number;
  lapses: number;
  intervals: Record<FlashGrade, string>;
}
export interface FlashStats {
  total: number;
  learned: number;
  mature: number;
  due: number;
  reviewedToday: number;
  againToday: number;
  newToday: number;
  newLeftToday: number;
  perModule: Record<string, { total: number; learned: number }>;
}
export interface FlashQueue {
  due: FlashCard[];
  new: FlashCard[];
  stats: FlashStats;
}

export interface SessionInfo {
  id: string;
  title: string;
  track: string;
  module?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CourseModule {
  id: string;
  title: string;
  objectives: string[];
  exam?: string[];
  optional?: boolean;
  items: number;
  labs: number;
  drills: number;
  stats: ModuleProgress;
  proof?: 'proven' | 'retained';
  proveit?: boolean;
  session?: string;
}
export interface ProveStatus {
  module: string;
  available: boolean;
  canStart: boolean;
  reason: string | null;
  learned: boolean;
  mastered: boolean;
  passed: boolean;
  passedAt: string | null;
  incidents: { total: number; need: number; have: number; ok: boolean };
  proven: boolean;
  retained: boolean;
  retainDue: string | null;
  cooldownUntil: string | null;
  openRun: string | null;
  runs: { id: string; startedAt: string; finishedAt: string | null; status: string; passed: boolean | null; sureRight: number | null; total: number | null }[];
  rule: { auto: number; pass: number; explainPass: number; retainDays: number; incidents: number; maxHints: number; cooldownHours: number };
}
export interface ProveExplain {
  id: string;
  prompt: string;
  answer: string;
  points: string[];
  rubric: string;
  ticks?: boolean[];
}
export interface ProveResult {
  review: { id: string; type: string; prompt: string; given?: string; expected: string; correct: boolean; sure: boolean; verdict: 'proven' | 'guess' | 'misconception' | 'gap'; explain?: string }[];
  sureRight: number;
  correct: number;
  total: number;
  pass: number;
  autoPassed: boolean;
  explain: ProveExplain[];
  explainScore: number | null;
  grader: 'self' | 'tutor' | null;
  feedback: string | null;
}
export interface ProveAnswers {
  answers: Record<string, string | number>;
  sure: Record<string, boolean>;
  explain: Record<string, string>;
}
export interface ProveRun {
  id: string;
  module: string;
  moduleTitle: string;
  status: 'open' | 'explain' | 'tutor' | 'done';
  passed: boolean | null;
  startedAt: string;
  finishedAt: string | null;
  items: (PracticeItemView & { explainWhy: boolean })[];
  saved: ProveAnswers;
  result?: ProveResult;
  rule: { auto: number; pass: number; explainPass: number };
}
export interface CourseSearchHit {
  module: string;
  title: string;
  chapter: string;
  snippet: string;
  where: 'title' | 'objective' | 'reading' | 'card' | 'lab';
  item?: string;
  lab?: string;
}
export interface ModuleProgressData {
  module: string;
  title: string;
  stats: Required<Pick<ModuleProgress, 'level' | 'levels'>> & ModuleProgress;
  labs: { total: number; done: number; tried: number };
  weak: { id: string; prompt: string; level: number; type: string; wrong: number; right: number; lastCorrect: boolean }[];
  days: { date: string; attempts: number; correct: number }[];
  cards: { total: number; learned: number; due: number };
  types: Record<string, { attempts: number; correct: number }>;
  next: { text: string; action: 'practice' | 'lab' | 'weak' | 'cards' | 'read' };
  activeDays: number;
  lastActive: string | null;
}
export interface GoalSettings {
  dailyGoal: number;
  reminder: string;
  studyDays: number[];
}
export interface Milestone {
  id: string;
  title: string;
  about: string;
  done: boolean;
  progress?: string;
}
export interface GoalsData {
  settings: GoalSettings;
  today: number;
  goalMet: boolean;
  streak: number;
  best: number;
  freezes: number;
  frozen: string[];
  milestones: Milestone[];
  plan: {
    examDate: string;
    daysLeft: number | null;
    modulesLeft: number;
    perWeek: number;
    phase: 'no-date' | 'done' | 'review' | 'learn';
    week: { id: string; title: string; chapter: string; done: number; target: number; started: boolean }[];
    thisWeek: { date: string; answers: number; study: boolean }[];
    weeklyTarget: number;
    weeklyDone: number;
    review?: string;
  };
}
export interface CourseChapter {
  id: string;
  title: string;
  summary?: string;
  modules: CourseModule[];
}

async function j<T>(res: Response): Promise<T> {
  if (res.status === 401) window.dispatchEvent(new Event('labpane:unauthorized'));
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.json();
}

const json = (body: unknown) => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export interface ExamItemView {
  id: string;
  type: 'mcq' | 'short' | string;
  prompt: string;
  options?: string[];
  lefts?: string[];
  kind?: string;
  step?: number;
  of?: number;
  testlet?: string; // set on every step of a scenario with several linked questions
  module: string;
  moduleTitle: string;
  domain: string;
}
export interface ExamDomainResult { id: string; name: string; weight: number; correct: number; total: number }
export interface ExamResult {
  score: number;
  correct: number;
  total: number;
  target: number;
  domains: ExamDomainResult[];
  weakest: { module: string; title: string; correct: number; total: number; pct: number }[];
  review: { id: string; prompt: string; options?: string[]; given?: string | number; expected: string; correct: boolean; explain?: string; testlet?: { step: number; of: number }; module: string; moduleTitle: string; domain: string }[];
}
export interface ExamState {
  id: string;
  size: number;
  startedAt: string;
  finishedAt: string | null;
  durationSec: number;
  items: ExamItemView[];
  answers: Record<string, string | number>;
  result?: ExamResult;
}
export interface ExamSummary { id: string; size: number; startedAt: string; finishedAt: string | null; score?: number; domains?: ExamDomainResult[] }

export interface TutorSettingsInfo {
  model: string;
  effort: string;
  classmate: boolean;
  models: { id: string; label: string; note: string }[];
  efforts: string[];
}

export interface LabTask extends PracticeItemView {
  done: boolean;
  tried: boolean;
}

export interface StudyProfile {
  examDate: string;
  experience: '' | 'new' | 'some' | 'working';
}

export const api = {
  profile: (track: string = getTrack()) => fetch(`/api/profile?track=${encodeURIComponent(track)}`).then(j<StudyProfile>),
  goals: (track: string = getTrack()) => fetch(`/api/goals?track=${encodeURIComponent(track)}`).then(j<GoalsData>),
  saveGoals: (g: Partial<GoalSettings>) => fetch('/api/goals/settings', { method: 'PUT', ...json(g) }).then(j<GoalSettings>),
  saveProfile: (p: Partial<StudyProfile>, track: string = getTrack()) => fetch(`/api/profile?track=${encodeURIComponent(track)}`, { method: 'PUT', ...json(p) }).then(j<StudyProfile>),
  flashcards: (module?: string, track: string = getTrack()) => fetch(`/api/flashcards?track=${track}${module ? `&module=${encodeURIComponent(module)}` : ''}`).then(j<FlashQueue>),
  flashStats: (track: string = getTrack()) => fetch(`/api/flashcards/stats?track=${track}`).then(j<FlashStats>),
  flashGrade: (id: string, grade: FlashGrade, track: string = getTrack()) => fetch('/api/flashcards/grade', { method: 'POST', ...json({ track, id, grade }) }).then(j<{ id: string; due: string; intervalDays: number; stats: FlashStats; intervals: Record<FlashGrade, string> }>),
  exams: (track: string = getTrack()) => fetch(`/api/exams?track=${track}`).then(j<ExamSummary[]>),
  examStart: (size: number, track: string = getTrack()) => fetch('/api/exams', { method: 'POST', ...json({ track, size }) }).then(j<ExamState>),
  exam: (id: string) => fetch(`/api/exams/${id}`).then(j<ExamState>),
  examSave: (id: string, answers: Record<string, string | number>) => fetch(`/api/exams/${id}/answers`, { method: 'PUT', ...json({ answers }) }).then(j),
  examSubmit: (id: string, answers: Record<string, string | number>) => fetch(`/api/exams/${id}/submit`, { method: 'POST', ...json({ answers }) }).then(j<ExamResult>),
  tutorSettings: () => fetch('/api/settings/tutor').then(j<TutorSettingsInfo>),
  saveTutorSettings: (body: { model?: string; effort?: string; classmate?: boolean }) => fetch('/api/settings/tutor', { method: 'PUT', ...json(body) }).then(j<{ model: string; effort: string; classmate: boolean }>),
  logout: () => fetch('/api/auth/logout', { method: 'POST' }).then(() => window.dispatchEvent(new Event('labpane:unauthorized'))),
  sessions: () => fetch('/api/sessions').then(j<SessionInfo[]>),
  create: (track: string = getTrack(), title?: string) => fetch('/api/sessions', { method: 'POST', ...json({ track, title }) }).then(j<SessionInfo>),
  createModule: (track: string, module: string) => fetch('/api/sessions', { method: 'POST', ...json({ track, module }) }).then(j<SessionInfo>),
  searchCourse: (q: string, track: string = getTrack()) =>
    fetch(`/api/course/search?track=${track}&q=${encodeURIComponent(q)}`).then(j<{ hits: CourseSearchHit[] }>),
  moduleProgress: (module: string, track: string = getTrack()) =>
    fetch(`/api/course/modules/${encodeURIComponent(module)}/progress?track=${track}`).then(j<ModuleProgressData>),
  course: (track: string) => fetch(`/api/course?track=${track}`).then(j<{ track: string; chapters: CourseChapter[] }>),
  practiceNext: (id: string, skip = false) => fetch(`/api/sessions/${id}/practice/next`, { method: 'POST', ...json({ skip }) }).then(j<{ pane: PaneState }>),
  practiceAnswer: (id: string, itemId: string, answer: string | number, sure?: boolean) =>
    fetch(`/api/sessions/${id}/practice/answer`, { method: 'POST', ...json({ itemId, answer, sure }) }).then(j<{ pane: PaneState }>),
  practiceSelfGrade: (id: string, itemId: string, correct: boolean) =>
    fetch(`/api/sessions/${id}/practice/self-grade`, { method: 'POST', ...json({ itemId, correct }) }).then(j<{ pane: PaneState }>),
  updateAccount: (body: { displayName?: string; currentPassword?: string; newPassword?: string }) =>
    fetch('/api/account', { method: 'PUT', ...json(body) }).then(j<{ user: Me }>),
  adminUsers: () => fetch('/api/admin/users').then(j<{ users: (Me & { createdAt: string; lastLogin?: string })[] }>),
  adminCreateUser: (body: { username: string; password: string; displayName?: string; role?: 'admin' | 'user' }) =>
    fetch('/api/admin/users', { method: 'POST', ...json(body) }).then(j<{ user: Me }>),
  adminUpdateUser: (id: number, body: { username?: string; displayName?: string; role?: 'admin' | 'user'; password?: string }) =>
    fetch(`/api/admin/users/${id}`, { method: 'PUT', ...json(body) }).then(j<{ user: Me }>),
  adminDeleteUser: (id: number) => fetch(`/api/admin/users/${id}`, { method: 'DELETE' }).then(j<{ ok: true }>),
  practiceLevel: (id: string, level: number) => fetch(`/api/sessions/${id}/practice/level`, { method: 'POST', ...json({ level }) }).then(j<{ pane: PaneState }>),
  practiceLabs: (id: string) => fetch(`/api/sessions/${id}/practice/labs`).then(j<{ tasks: LabTask[] }>),
  practicePick: (id: string, itemId: string, tab?: 'practice' | 'lab') =>
    fetch(`/api/sessions/${id}/practice/pick`, { method: 'POST', ...json({ itemId, tab }) }).then(j<{ pane: PaneState }>),
  practiceShowTopology: (id: string) => fetch(`/api/sessions/${id}/practice/show-topology`, { method: 'POST', ...json({}) }).then(j<{ pane: PaneState }>),
  practiceSetupTask: (id: string, itemId: string) =>
    fetch(`/api/sessions/${id}/practice/setup-task`, { method: 'POST', ...json({ itemId }) }).then(j<{ pane: PaneState }>),
  practiceCheckLab: (id: string, itemId: string) =>
    fetch(`/api/sessions/${id}/practice/check-lab`, { method: 'POST', ...json({ itemId }) }).then(j<{ pane: PaneState; passed: boolean }>),
  get: (id: string) =>
    fetch(`/api/sessions/${id}`).then(j<{ session: SessionInfo; messages: ChatMessage[]; pane: PaneState; running: boolean }>),
  rename: (id: string, title: string) => fetch(`/api/sessions/${id}`, { method: 'PATCH', ...json({ title }) }).then(j),
  remove: (id: string) => fetch(`/api/sessions/${id}`, { method: 'DELETE' }).then(j),
  send: (id: string, text: string) => fetch(`/api/sessions/${id}/messages`, { method: 'POST', ...json({ text }) }).then(j),
  stop: (id: string) => fetch(`/api/sessions/${id}/stop`, { method: 'POST' }).then(j),
  labs: () => fetch('/api/labs').then(j<{ available: boolean; labs: LabInfo[]; error?: string }>),
  labDeploy: (id: string, lab: string, reset = false) => fetch(`/api/sessions/${id}/lab/deploy`, { method: 'POST', ...json({ lab, reset }) }).then(j),
  wlc: (lab: string, node: string) => fetch(`/api/labs/${encodeURIComponent(lab)}/nodes/${encodeURIComponent(node)}/wlc`).then(j<WlcView>),
  wlcApply: (lab: string, node: string, lines: string[]) =>
    fetch(`/api/labs/${encodeURIComponent(lab)}/nodes/${encodeURIComponent(node)}/wlc`, { method: 'POST', ...json({ lines }) }).then(j<{ ran: string[]; error?: string; message?: string; view: WlcView }>),
  devFiles: (lab: string, node: string) => fetch(`/api/labs/${encodeURIComponent(lab)}/nodes/${encodeURIComponent(node)}/files`).then(j<{ files: { name: string; content: string }[] }>),
  devSave: (lab: string, node: string, name: string, content: string | null) =>
    fetch(`/api/labs/${encodeURIComponent(lab)}/nodes/${encodeURIComponent(node)}/files`, { method: 'PUT', ...json({ name, content }) }).then(j<{ files: { name: string; content: string }[] }>),
  incidents: (module: string) => fetch(`/api/course/modules/${encodeURIComponent(module)}/incidents`).then(j<{ incidents: IncidentInfo[] }>),
  proveStatus: (module: string) => fetch(`/api/proveit/${encodeURIComponent(module)}`).then(j<ProveStatus>),
  proveStart: (module: string) => fetch(`/api/proveit/${encodeURIComponent(module)}/start`, { method: 'POST', ...json({}) }).then(j<ProveRun>),
  proveRun: (id: string) => fetch(`/api/proveit/runs/${id}`).then(j<ProveRun>),
  proveSave: (id: string, a: ProveAnswers) => fetch(`/api/proveit/runs/${id}/answers`, { method: 'PUT', ...json(a) }).then(j<{ ok: boolean }>),
  proveSubmit: (id: string, a: ProveAnswers) => fetch(`/api/proveit/runs/${id}/submit`, { method: 'POST', ...json(a) }).then(j<ProveRun>),
  proveSelfGrade: (id: string, ticks: Record<string, boolean[]>) => fetch(`/api/proveit/runs/${id}/self-grade`, { method: 'POST', ...json({ ticks }) }).then(j<ProveRun>),
  proveTeachback: (id: string) => fetch(`/api/proveit/runs/${id}/teachback`, { method: 'POST', ...json({}) }).then(j<{ sessionId: string }>),
  proveSelfCheck: (id: string) => fetch(`/api/proveit/runs/${id}/self-check`, { method: 'POST', ...json({}) }).then(j<ProveRun>),
  incidentSummary: () => fetch('/api/incidents/summary').then(j<Record<string, { total: number; solved: number }>>),
  incident: (id: string, action: 'start' | 'check' | 'hint' | 'giveup' | 'close', incident?: string) =>
    fetch(`/api/sessions/${id}/incidents/${action}`, { method: 'POST', ...json(incident ? { incident } : {}) }).then(j<{ ok: boolean; incident: IncidentPane | null }>),
  labWalk: (id: string, body: { from: string; to: string; kind: 'ping' | 'tcp' | 'dns'; port?: number; clear?: boolean; predict?: boolean }) =>
    fetch(`/api/sessions/${id}/lab/walk`, { method: 'POST', ...json(body) }).then(j<{ ok: boolean; summary: string; steps: number }>),
  labDestroy: (id: string) => fetch(`/api/sessions/${id}/lab/destroy`, { method: 'POST', ...json({}) }).then(j),
  setPane: (id: string, patch: Partial<Pick<PaneState, 'activeTab' | 'activeDiagram' | 'hop' | 'view'>> & { labNode?: string; dismissQuestion?: boolean; dismissPlan?: boolean }) =>
    fetch(`/api/sessions/${id}/pane`, { method: 'POST', ...json(patch) }).then(j),
  concepts: (track: string) => fetch(`/api/concepts?track=${track}`).then(j<Concept[]>),
  review: (track: string) => fetch(`/api/review?track=${track}`).then(j<Concept[]>),
  predict: (id: string, hop: number, guesses: Record<string, string>, reasoning: string) =>
    fetch(`/api/sessions/${id}/predict`, { method: 'POST', ...json({ hop, guesses, reasoning }) }).then(j<{ result: PredictionResult }>),
};

/** Subscribes to a session's live events, reconnecting if the socket drops. */
export function subscribe(id: string, onEvent: (ev: ServerEvent) => void) {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry: ReturnType<typeof setTimeout>;
  const connect = () => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/api/sessions/${id}/events`);
    ws.onmessage = (m) => onEvent(JSON.parse(m.data));
    ws.onclose = () => {
      if (!closed) retry = setTimeout(connect, 1500);
    };
  };
  connect();
  return () => {
    closed = true;
    clearTimeout(retry);
    ws?.close();
  };
}

// "Build it" config drills.
export type DrillMode = 'hints' | 'recall' | 'timed';
export interface DrillSummary { id: string; title: string; level: number; device?: string; mode: DrillMode; mastered: boolean; best?: number }
export interface DrillDetail { id: string; module: string; title: string; level: number; device?: string; spec: string; mode: DrillMode; hints: string[]; target_seconds: number; mastered: boolean; best?: number }
export interface DrillCheck {
  correct: boolean;
  results: { label: string; ok: boolean }[];
  forbidden: string[];
  solution: string;
  mode: DrillMode;
  seconds?: number;
  target_seconds: number;
  next: { mode: DrillMode; mastered: boolean; best?: number };
}
export const buildit = {
  list: (module: string, track: string = getTrack()) => fetch(`/api/buildit?track=${track}&module=${encodeURIComponent(module)}`).then(j<{ drills: DrillSummary[] }>),
  drill: (id: string, track: string = getTrack()) => fetch(`/api/buildit/drill/${encodeURIComponent(id)}?track=${track}`).then(j<DrillDetail>),
  check: (id: string, body: { config: string; seconds?: number; mode?: DrillMode }, track: string = getTrack()) =>
    fetch(`/api/buildit/drill/${encodeURIComponent(id)}/check`, { method: 'POST', ...json({ track, ...body }) }).then(j<DrillCheck>),
};

// --- Today's practice (daily mixed session) ---
export type DailyEntry =
  | { kind: 'item'; module: string; moduleTitle: string; item: import('./types').PracticeItemView }
  | { kind: 'drill'; module: string; moduleTitle: string; drillId: string };
export interface DailySession {
  entries: DailyEntry[];
  total: number;
  counts: { due: number; fresh: number; drills: number };
  nothingStudied: boolean;
}
export type DailyAnswer = { correct: boolean; expected: string; explain?: string } | { rubric: string };
export const dailyApi = {
  get: (track: string = getTrack()) => fetch(`/api/daily?track=${track}`).then(j<DailySession>),
  count: (track: string = getTrack()) => fetch(`/api/daily/count?track=${track}`).then(j<{ due: number }>),
  answer: (module: string, itemId: string, answer: string | number, track: string = getTrack()) =>
    fetch('/api/daily/answer', { method: 'POST', ...json({ track, module, itemId, answer }) }).then(j<DailyAnswer>),
  grade: (module: string, itemId: string, correct: boolean, track: string = getTrack()) =>
    fetch('/api/daily/grade', { method: 'POST', ...json({ track, module, itemId, correct }) }).then(j<{ ok: true }>),
};

// --- Speed drills ---
export interface SpeedKind { id: string; title: string; target: number; best: number | null }
export interface SpeedBatch { kind: string; title: string; target: number; best: number | null; seed: number; items: { i: number; prompt: string }[] }
export interface SpeedResult { correct: number; count: number; seconds: number; target: number; best: number | null; newBest: boolean; results: { correct: boolean; expected: string }[] }
export const speedApi = {
  kinds: () => fetch('/api/speed').then(j<{ kinds: SpeedKind[] }>),
  batch: (kind: string) => fetch(`/api/speed/${encodeURIComponent(kind)}`).then(j<SpeedBatch>),
  check: (kind: string, seed: number, i: number, answer: string) =>
    fetch(`/api/speed/${encodeURIComponent(kind)}/check`, { method: 'POST', ...json({ seed, i, answer }) }).then(j<{ correct: boolean; expected: string }>),
  result: (kind: string, seed: number, answers: string[], seconds: number) =>
    fetch(`/api/speed/${encodeURIComponent(kind)}/result`, { method: 'POST', ...json({ seed, answers, seconds }) }).then(j<SpeedResult>),
};

export interface WlcWlan { id: number; profile: string; ssid: string; iface: string; enabled: boolean; broadcast: boolean; wpa: boolean; wpa2: boolean; wpa3: boolean; psk: boolean; dot1x: boolean; sae: boolean; radius: number[]; hasKey: boolean }
export interface WlcView {
  name: string; ip: string; mask: string; gw: string; mgmtVlan?: number; version: string; unsaved: boolean;
  ifaces: { name: string; vlan: number; ip?: string; mask?: string; gw?: string }[];
  wlans: WlcWlan[];
  radius: { index: number; ip: string; port: number }[];
  aps: { name: string; ip: string; mac: string; joined: boolean }[];
}
