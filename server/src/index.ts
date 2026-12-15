import Fastify from 'fastify';
import { IncidentError, checkIncident, giveUp, incidentSummary, listIncidents, nextHint, startIncident, startClusterIncident, isClusterIncident } from './practice/incidents.js';
import { devFiles, devHttp, devSave, devSsh, incidentDefs, simDefs, simWalk, wlcApply, wlcView } from './sim/labs.js';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as auth from './auth.js';
import type { WebSocket } from 'ws';
import * as store from './db.js';
import { runTurn, stopTurn, isRunning } from './tutor.js';
import { emptyPane, type PaneState, type ServerEvent } from './types.js';
import { publicPane, checkPrediction, predictionMessage } from './pane.js';
import { loadCourse, findModule } from './practice/course.js';
import { searchCourse } from './practice/search.js';
import { moduleProgress, studyRecord } from './practice/progress.js';
import { goals, saveGoalSettings, studyCalendar } from './practice/goals.js';
import { startExam, getExam, saveAnswers, submitExam, listExams, readiness } from './practice/exam.js';
import { ProveError, hasProveit, proveStatus, proveBadges, startRun, getRun, saveRun, submitRun, selfGradeRun, startTeachback, cancelTeachback, type ProveAnswers } from './practice/proveit.js';
import { studyQueue, gradeCard, previewIntervals, stats as flashStats, type FlashGrade } from './practice/flashcards.js';
import { moduleStats, allItems } from './practice/engine.js';
import { PracticeError, gradePractice, practiceNext, practiceAnswer, checkLabItem, prepareLabTask, refreshStats, showPracticeTopology, topologyFor, moduleLabTasks, pickItem, chooseLevel } from './practice/service.js';
import { labsAvailable, listLabs, getLab, deployLab, destroyLab, openShell } from './labs.js';
import { drillsFor, drillById, drillMode, drillView, checkDrill, recordDrill, DEFAULT_TARGET, type Mode } from './practice/buildit.js';

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' } });
await app.register(websocket);

// ---- Accounts and login (username + password, session cookies) ----
// Each account studies in its own database (see db.ts); a request runs as its signed-in user.
// Only the owner account (user 1, whose Claude subscription this is) gets the tutor and real labs.
if (!auth.authDisabled() && process.env.LABPANE_PASSWORD && !auth.hasUsers()) {
  // One-time bootstrap from the environment; after that the variable can be removed.
  auth.createUser(process.env.LABPANE_ADMIN ?? 'admin', process.env.LABPANE_PASSWORD, 'admin');
  app.log.warn('Owner account created from LABPANE_PASSWORD. Remove the variable; manage accounts with: docker exec -it labpane labpane-passwd');
}
const PUBLIC_API = new Set(['GET /api/health', 'GET /api/auth/status', 'POST /api/auth/login', 'POST /api/auth/logout']);

declare module 'fastify' {
  interface FastifyRequest {
    user?: auth.User;
  }
}
/** Without login (LABPANE_AUTH=off: local dev and tests) everything runs as the owner. */
const devOwner = (): auth.User => ({ id: store.OWNER_ID, username: 'owner', displayName: 'Owner', role: 'admin', owner: true, createdAt: '' });
const me = (req: { user?: auth.User }) => req.user ?? devOwner();

app.addHook('onRequest', (req, reply, done) => {
  if (auth.authDisabled()) return done();
  const url = req.url.split('?')[0];
  // Reject cross-site requests that change state or open sockets (defence in depth on top of SameSite=Strict).
  const origin = req.headers.origin;
  const isWs = (req.headers.upgrade ?? '').toLowerCase() === 'websocket';
  if (origin && (req.method !== 'GET' || isWs)) {
    let ok = false;
    try {
      ok = new URL(origin).host === req.headers.host;
    } catch {}
    if (!ok) {
      reply.code(403).send({ error: 'Cross-site request refused' });
      return;
    }
  }
  if (!url.startsWith('/api/')) return done(); // the app shell and assets load, then show the login screen
  const user = auth.sessionUser(auth.readCookie(req.headers.cookie));
  if (!user && !PUBLIC_API.has(`${req.method} ${url}`)) {
    reply.code(401).send({ error: 'Login required' });
    return;
  }
  req.user = user;
  // Everything this request does (and the tutor turn or socket it starts) reads and writes this user's data.
  if (user) store.runAsUser(user.id, done);
  else done();
});

const publicUser = (u: auth.User) => ({ id: u.id, username: u.username, displayName: u.displayName, role: u.role, owner: u.owner, tutor: u.owner });

app.get('/api/auth/status', async (req) => ({
  required: !auth.authDisabled(),
  configured: auth.authDisabled() || auth.hasUsers(),
  authenticated: auth.authDisabled() || !!req.user,
  user: req.user || auth.authDisabled() ? publicUser(me(req)) : undefined,
}));

app.post<{ Body: { username?: string; password?: string } }>('/api/auth/login', async (req, reply) => {
  if (auth.authDisabled()) return { ok: true };
  if (!auth.hasUsers()) return reply.code(409).send({ error: 'No account yet. On the server run: docker exec -it labpane labpane-passwd' });
  const wait = auth.loginBlockedFor(req.ip);
  if (wait) return reply.code(429).header('Retry-After', String(wait)).send({ error: `Too many attempts. Try again in ${Math.ceil(wait / 60)} min.` });
  const name = typeof req.body?.username === 'string' ? req.body.username.slice(0, 64) : '';
  const pw = typeof req.body?.password === 'string' ? req.body.password.slice(0, 1024) : '';
  const user = name && pw ? auth.verifyLogin(name, pw) : undefined;
  if (!user) {
    auth.recordFailure(req.ip);
    app.log.warn({ ip: req.ip }, 'failed login');
    await new Promise((r) => setTimeout(r, 400));
    return reply.code(401).send({ error: 'Wrong username or password' });
  }
  auth.clearFailures(req.ip);
  const token = auth.createSession(user.id, req.headers['user-agent']);
  reply.header('Set-Cookie', auth.sessionCookie(token, req.protocol === 'https'));
  return { ok: true, user: publicUser(user) };
});

app.post('/api/auth/logout', async (req, reply) => {
  auth.endSession(auth.readCookie(req.headers.cookie));
  reply.header('Set-Cookie', auth.clearCookie());
  return { ok: true };
});

// Your own account: name and password.
app.put<{ Body: { displayName?: string; currentPassword?: string; newPassword?: string } }>('/api/account', async (req, reply) => {
  if (auth.authDisabled()) return reply.code(400).send({ error: 'Accounts are off on this server.' });
  const u = me(req);
  try {
    if (typeof req.body?.displayName === 'string') auth.updateUser(u.id, { displayName: req.body.displayName.slice(0, 60) });
    if (typeof req.body?.newPassword === 'string') {
      if (!auth.verifyUserPassword(u.id, String(req.body.currentPassword ?? ''))) return reply.code(403).send({ error: 'Your current password is not right.' });
      auth.setPassword(u.id, req.body.newPassword);
      // stay signed in on this browser
      const token = auth.createSession(u.id, req.headers['user-agent']);
      reply.header('Set-Cookie', auth.sessionCookie(token, req.protocol === 'https'));
    }
    return { user: publicUser(auth.getUser(u.id)!) };
  } catch (e: any) {
    return reply.code(400).send({ error: e.message });
  }
});

// Admin: manage accounts. There is no public sign-up; an admin creates each account.
const adminOnly = (req: { user?: auth.User }, reply: any) => {
  if (me(req).role !== 'admin') {
    reply.code(403).send({ error: 'Only an admin can manage accounts.' });
    return false;
  }
  return true;
};
app.get('/api/admin/users', async (req, reply) => {
  if (!adminOnly(req, reply)) return reply;
  return { users: auth.listUsers().map((u) => ({ ...publicUser(u), createdAt: u.createdAt, lastLogin: u.lastLogin })) };
});
app.post<{ Body: { username?: string; password?: string; displayName?: string; role?: auth.Role } }>('/api/admin/users', async (req, reply) => {
  if (!adminOnly(req, reply)) return reply;
  const b = req.body ?? {};
  try {
    const u = auth.createUser(String(b.username ?? ''), String(b.password ?? ''), b.role === 'admin' ? 'admin' : 'user', b.displayName);
    return { user: publicUser(u) };
  } catch (e: any) {
    return reply.code(400).send({ error: e.message });
  }
});
app.put<{ Params: { id: string }; Body: { username?: string; displayName?: string; role?: auth.Role; password?: string } }>('/api/admin/users/:id', async (req, reply) => {
  if (!adminOnly(req, reply)) return reply;
  const id = Number(req.params.id);
  const b = req.body ?? {};
  try {
    if (b.role !== undefined && b.role !== 'admin' && b.role !== 'user') throw new Error('Unknown role');
    if (b.role === 'user' && id === me(req).id) throw new Error('You cannot remove your own admin role.');
    const u = auth.updateUser(id, { username: b.username, displayName: b.displayName, role: b.role });
    if (typeof b.password === 'string') auth.setPassword(id, b.password);
    return { user: publicUser(u) };
  } catch (e: any) {
    return reply.code(400).send({ error: e.message });
  }
});
app.delete<{ Params: { id: string } }>('/api/admin/users/:id', async (req, reply) => {
  if (!adminOnly(req, reply)) return reply;
  const id = Number(req.params.id);
  if (id === me(req).id) return reply.code(400).send({ error: 'You cannot delete your own account.' });
  try {
    auth.deleteUser(id);
    return { ok: true };
  } catch (e: any) {
    return reply.code(400).send({ error: e.message });
  }
});

/** The tutor runs on the owner's Claude subscription, so it is the owner's alone. */
const tutorOnly = (req: { user?: auth.User }, reply: any) => {
  if (!me(req).owner) {
    reply.code(403).send({ error: 'The AI tutor is only on the owner account. Everything else works without it.' });
    return false;
  }
  return true;
};

// Browser subscribers per session.
const subs = new Map<string, Set<WebSocket>>();
const broadcast = (sessionId: string) => (ev: ServerEvent) => {
  const data = JSON.stringify(ev);
  for (const ws of subs.get(sessionId) ?? []) if (ws.readyState === ws.OPEN) ws.send(data);
};

import { EFFORTS, MODELS, saveStudyProfile, saveTutorSettings, studyProfile, tutorSettings, type StudyProfile, type TutorSettings } from './settings.js';

const TRACKS = ['ccna', 'cka'];

app.get('/api/health', async () => ({ ok: true }));

app.get('/api/settings/tutor', async (req, reply) => {
  if (!tutorOnly(req, reply)) return reply;
  return { ...tutorSettings(), models: MODELS, efforts: EFFORTS };
});
app.put<{ Body: Partial<TutorSettings> }>('/api/settings/tutor', async (req, reply) => {
  if (!tutorOnly(req, reply)) return reply;
  try {
    return saveTutorSettings({ model: req.body?.model, effort: req.body?.effort, classmate: typeof req.body?.classmate === 'boolean' ? req.body.classmate : undefined });
  } catch (e: any) {
    return reply.code(400).send({ error: e.message });
  }
});

app.get<{ Querystring: { track?: string } }>('/api/profile', async (req) => studyProfile(req.query.track ?? 'ccna'));
app.get<{ Querystring: { track?: string } }>('/api/record', async (req) => studyRecord(req.query.track ?? 'ccna'));
app.get<{ Querystring: { track?: string } }>('/api/goals', async (req) => goals(req.query.track ?? 'ccna'));
app.put<{ Body: any }>('/api/goals/settings', async (req, reply) => {
  try {
    const b = (req.body ?? {}) as any;
    return saveGoalSettings({ dailyGoal: b.dailyGoal, reminder: b.reminder, studyDays: b.studyDays });
  } catch (e: any) {
    return reply.code(400).send({ error: String(e.message ?? e) });
  }
});
app.get('/api/goals/calendar.ics', async (req, reply) => {
  const base = `${req.protocol}://${req.headers.host ?? 'localhost'}/`;
  reply.header('content-type', 'text/calendar; charset=utf-8').header('content-disposition', 'attachment; filename="labpane-study.ics"');
  return studyCalendar(base);
});
app.put<{ Body: Partial<StudyProfile>; Querystring: { track?: string } }>('/api/profile', async (req, reply) => {
  try {
    return saveStudyProfile({ examDate: req.body?.examDate, experience: req.body?.experience }, req.query.track ?? 'ccna');
  } catch (e: any) {
    return reply.code(400).send({ error: e.message });
  }
});

app.get('/api/sessions', async () => store.listSessions());

app.post<{ Body: { track?: string; title?: string; module?: string } }>('/api/sessions', async (req, reply) => {
  const track = req.body?.track ?? 'ccna';
  if (!TRACKS.includes(track)) return reply.code(400).send({ error: `Unknown track ${track}` });
  let s;
  if (req.body?.module) {
    const found = findModule(track, req.body.module);
    if (!found) return reply.code(404).send({ error: 'Unknown module' });
    const pane0 = emptyPane();
    const t = topologyFor(found.module);
    if (t) {
      pane0.topology = structuredClone(t);
      if (t.view) pane0.view = t.view;
    }
    s = store.createSession(randomUUID(), found.module.title, track, found.module.id, pane0);
    // Open on the first practice item, so there is something to do before the tutor says anything.
    practiceNext(s.id);
    // ...but open on the Read tab: learn first, then practice.
    if (found.module.reading) {
      const p = store.getPane(s.id);
      p.activeTab = 'read';
      store.savePane(s.id, p);
    }
    s = store.getSession(s.id)!;
  } else {
    const title = req.body?.title?.trim() || `New ${track.toUpperCase()} session`;
    s = store.createSession(randomUUID(), title, track);
  }
  return { id: s.id, title: s.title, track: s.track, module: s.module, created_at: s.created_at, updated_at: s.updated_at };
});

app.get<{ Querystring: { track?: string } }>('/api/readiness', async (req, reply) => readiness(req.query.track ?? 'ccna') ?? reply.code(404).send({ error: 'No course' }));

// Flashcards (FSRS): due reviews plus today's new cards, optionally for one module.
app.get<{ Querystring: { track?: string; module?: string } }>('/api/flashcards', async (req) => {
  const track = req.query.track ?? 'ccna';
  const q = studyQueue(track, { module: req.query.module || undefined });
  const withIv = (c: (typeof q.due)[number]) => ({ ...c, intervals: previewIntervals(track, c.id) });
  return { due: q.due.map(withIv), new: q.new.map(withIv), stats: q.stats };
});
app.get<{ Querystring: { track?: string } }>('/api/flashcards/stats', async (req) => flashStats(req.query.track ?? 'ccna'));
app.post<{ Body: { track?: string; id?: string; grade?: FlashGrade } }>('/api/flashcards/grade', async (req, reply) => {
  const track = req.body?.track ?? 'ccna';
  const res = req.body?.id && req.body.grade ? gradeCard(track, req.body.id, req.body.grade) : undefined;
  if (!res) return reply.code(400).send({ error: 'Unknown card or grade' });
  return { ...res, intervals: previewIntervals(track, res.id) };
});

// Prove it: the final per-module check (unseen questions, sure-only scoring, explain-why, incidents).
const proveErr = (reply: any, e: any) => reply.code(e instanceof ProveError ? e.status : 400).send({ error: String(e?.message ?? e) });
app.get<{ Params: { module: string }; Querystring: { track?: string } }>('/api/proveit/:module', async (req, reply) => {
  try {
    return proveStatus(req.query.track ?? 'ccna', req.params.module);
  } catch (e) {
    return proveErr(reply, e);
  }
});
app.get<{ Querystring: { track?: string } }>('/api/proveit-badges', async (req) => {
  const track = req.query.track ?? 'ccna';
  return proveBadges(track, (loadCourse(track)?.chapters ?? []).flatMap((c) => c.modules.map((m) => m.id)));
});
app.post<{ Params: { module: string }; Body: { track?: string } }>('/api/proveit/:module/start', async (req, reply) => {
  try {
    return startRun(req.body?.track ?? 'ccna', req.params.module);
  } catch (e) {
    return proveErr(reply, e);
  }
});
app.get<{ Params: { id: string } }>('/api/proveit/runs/:id', async (req, reply) => getRun(req.params.id) ?? reply.code(404).send({ error: 'Not found' }));
app.put<{ Params: { id: string }; Body: ProveAnswers }>('/api/proveit/runs/:id/answers', async (req, reply) => {
  try {
    return saveRun(req.params.id, req.body) ? { ok: true } : reply.code(409).send({ error: 'Already handed in' });
  } catch (e) {
    return proveErr(reply, e);
  }
});
app.post<{ Params: { id: string }; Body: ProveAnswers }>('/api/proveit/runs/:id/submit', async (req, reply) => {
  try {
    return submitRun(req.params.id, req.body);
  } catch (e) {
    return proveErr(reply, e);
  }
});
app.post<{ Params: { id: string }; Body: { ticks?: Record<string, boolean[]> } }>('/api/proveit/runs/:id/self-grade', async (req, reply) => {
  try {
    return selfGradeRun(req.params.id, req.body?.ticks ?? {});
  } catch (e) {
    return proveErr(reply, e);
  }
});
// Owner: the tutor checks the explanations in a teach-back session of its own.
app.post<{ Params: { id: string } }>('/api/proveit/runs/:id/teachback', async (req, reply) => {
  if (!tutorOnly(req, reply)) return reply;
  const run = getRun(req.params.id);
  if (!run) return reply.code(404).send({ error: 'Not found' });
  const s = store.createSession(randomUUID(), `Prove it: ${run.moduleTitle}`, 'ccna');
  try {
    const prompt = startTeachback(run.id, s.id);
    startTurn(s.id, prompt);
  } catch (e) {
    store.deleteSession(s.id);
    return proveErr(reply, e);
  }
  return { sessionId: s.id };
});
app.post<{ Params: { id: string } }>('/api/proveit/runs/:id/self-check', async (req, reply) => {
  try {
    return cancelTeachback(req.params.id);
  } catch (e) {
    return proveErr(reply, e);
  }
});

// Timed mock exams across the whole course.
app.get<{ Querystring: { track?: string } }>('/api/exams', async (req) => listExams(req.query.track ?? 'ccna'));
app.post<{ Body: { track?: string; size?: number } }>('/api/exams', async (req, reply) => {
  try {
    return startExam(req.body?.track ?? 'ccna', Number(req.body?.size ?? 50));
  } catch (e: any) {
    return reply.code(400).send({ error: String(e?.message ?? e) });
  }
});
app.get<{ Params: { id: string } }>('/api/exams/:id', async (req, reply) => getExam(req.params.id) ?? reply.code(404).send({ error: 'Not found' }));
app.put<{ Params: { id: string }; Body: { answers?: Record<string, string | number> } }>('/api/exams/:id/answers', async (req, reply) =>
  saveAnswers(req.params.id, req.body?.answers ?? {}) ? { ok: true } : reply.code(409).send({ error: 'Exam is finished or missing' }),
);
app.post<{ Params: { id: string }; Body: { answers?: Record<string, string | number> } }>('/api/exams/:id/submit', async (req, reply) =>
  submitExam(req.params.id, req.body?.answers ?? {}) ?? reply.code(404).send({ error: 'Not found' }),
);

// Course outline with progress, and the latest session for each module.
app.get<{ Querystring: { track?: string } }>('/api/course', async (req, reply) => {
  const track = req.query.track ?? 'ccna';
  const c = loadCourse(track);
  if (!c) return reply.code(404).send({ error: 'No course for this track' });
  const latest = new Map<string, string>();
  for (const s of store.listSessions() as any[]) if (s.module && !latest.has(s.module)) latest.set(s.module, s.id);
  const proof = proveBadges(track, c.chapters.flatMap((ch) => ch.modules.map((m) => m.id)));
  return {
    track,
    chapters: c.chapters.map((ch) => ({
      id: ch.id,
      title: ch.title,
      summary: ch.summary,
      modules: ch.modules.map((m) => ({
        id: m.id,
        title: m.title,
        objectives: m.objectives,
        exam: m.exam,
        optional: m.optional,
        items: allItems(m).length,
        labs: m.items.filter((i) => i.type === 'lab').length,
        drills: m.generators.length,
        stats: moduleStats(m),
        proof: proof[m.id],
        proveit: hasProveit(m),
        session: latest.get(m.id),
      })),
    })),
  };
});

app.get<{ Params: { module: string }; Querystring: { track?: string } }>('/api/course/modules/:module/progress', async (req, reply) => {
  const p = moduleProgress(req.query.track ?? 'ccna', req.params.module);
  return p ?? reply.code(404).send({ error: 'No such module' });
});
app.get<{ Querystring: { q?: string; track?: string } }>('/api/course/search', async (req) => ({ hits: searchCourse(req.query.track ?? 'ccna', String(req.query.q ?? '').slice(0, 80)) }));

const practiceRoute = (fn: (id: string, body: any) => Promise<any> | any) => async (req: any, reply: any) => {
  const { id } = req.params;
  try {
    const r = await fn(id, req.body ?? {});
    // Read back from the store: a tutor turn started by this request may already have changed it.
    const pane = publicPane(store.getPane(id));
    broadcast(id)({ type: 'pane', pane });
    return { ok: true, pane, ...(r.passed !== undefined ? { passed: r.passed } : {}) };
  } catch (e: any) {
    if (e instanceof PracticeError) return reply.code(e.status).send({ error: e.message });
    throw e;
  }
};
app.post<{ Params: { id: string } }>('/api/sessions/:id/practice/next', practiceRoute((id, body) => practiceNext(id, Date.now(), !!body.skip)));
app.post<{ Params: { id: string } }>('/api/sessions/:id/practice/answer', practiceRoute((id, body) => {
  if (typeof body.itemId !== 'string' || (typeof body.answer !== 'string' && typeof body.answer !== 'number')) throw new PracticeError('itemId and answer are required');
  const pending = store.getPane(id).practice?.item;
  if (pending?.type === 'free' && isRunning(id)) throw new PracticeError('The tutor is still replying. Send your answer when it is done.', 409);
  const r = practiceAnswer(id, body.itemId, body.answer, typeof body.sure === 'boolean' ? body.sure : undefined);
  // Free-text answers go to the tutor; without one, the learner compares with the rubric and grades it.
  if (r.forward && store.isOwner()) startTurn(id, r.forward);
  return { pane: r.pane };
}));
app.post<{ Params: { id: string } }>('/api/sessions/:id/practice/self-grade', practiceRoute((id, body) => {
  if (typeof body.itemId !== 'string' || typeof body.correct !== 'boolean') throw new PracticeError('itemId and correct are required');
  const p = store.getPane(id).practice;
  if (!p?.item || p.item.id !== body.itemId || p.item.type !== 'free') throw new PracticeError('Only free-text answers are self-graded.');
  return gradePractice(id, body.itemId, body.correct, body.correct ? 'You marked this right against the model answer.' : 'You marked this as missed: read the model answer once more.');
}));
app.get<{ Params: { id: string } }>('/api/sessions/:id/practice/labs', async (req, reply) => {
  try {
    return moduleLabTasks(req.params.id);
  } catch (e: any) {
    if (e instanceof PracticeError) return reply.code(e.status).send({ error: e.message });
    throw e;
  }
});
app.post<{ Params: { id: string } }>('/api/sessions/:id/practice/level', practiceRoute((id, body) => chooseLevel(id, Number(body.level))));
app.post<{ Params: { id: string } }>('/api/sessions/:id/practice/pick', practiceRoute((id, body) => {
  if (typeof body.itemId !== 'string') throw new PracticeError('itemId is required');
  const tabs = ['practice', 'lab'];
  return pickItem(id, body.itemId, tabs.includes(body.tab) ? body.tab : undefined);
}));
app.post<{ Params: { id: string } }>('/api/sessions/:id/practice/show-topology', practiceRoute((id) => showPracticeTopology(id)));
app.post<{ Params: { id: string } }>('/api/sessions/:id/practice/check-lab', practiceRoute((id, body) => checkLabItem(id, body.itemId)));
app.post<{ Params: { id: string } }>('/api/sessions/:id/practice/setup-task', practiceRoute((id, body) => prepareLabTask(id, body.itemId)));
app.post<{ Params: { id: string } }>('/api/sessions/:id/practice/refresh', practiceRoute((id) => {
  const pane = refreshStats(id);
  store.savePane(id, pane);
  return { pane };
}));

app.get<{ Params: { id: string } }>('/api/sessions/:id', async (req, reply) => {
  const s = store.getSession(req.params.id);
  if (!s) return reply.code(404).send({ error: 'Not found' });
  return {
    session: { id: s.id, title: s.title, track: s.track, module: s.module, created_at: s.created_at, updated_at: s.updated_at },
    messages: store.getMessages(s.id),
    pane: publicPane(JSON.parse(s.pane) as PaneState),
    running: isRunning(s.id),
  };
});

app.patch<{ Params: { id: string }; Body: { title: string } }>('/api/sessions/:id', async (req, reply) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
  if (!title) return reply.code(400).send({ error: 'title is required' });
  if (!store.getSession(req.params.id)) return reply.code(404).send({ error: 'Not found' });
  store.renameSession(req.params.id, title);
  return { ok: true };
});

app.delete<{ Params: { id: string } }>('/api/sessions/:id', async (req) => {
  stopTurn(req.params.id);
  store.deleteSession(req.params.id);
  return { ok: true };
});

function startTurn(id: string, text: string) {
  // Title new sessions from their first message.
  const s0 = store.getSession(id);
  if (store.getMessages(id).length === 0 && s0 && !s0.module && /^New \w+ session$/.test(s0.title)) store.renameSession(id, text.slice(0, 60));
  runTurn(id, text, broadcast(id)).catch((e) => {
    app.log.error(e);
    broadcast(id)({ type: 'turn_end', error: String(e?.message ?? e) });
  });
}

app.post<{ Params: { id: string }; Body: { text: string } }>('/api/sessions/:id/messages', async (req, reply) => {
  const { id } = req.params;
  const text = req.body?.text?.trim();
  if (!text) return reply.code(400).send({ error: 'Empty message' });
  if (!store.getSession(id)) return reply.code(404).send({ error: 'Not found' });
  if (!tutorOnly(req, reply)) return reply;
  if (isRunning(id)) return reply.code(409).send({ error: 'A reply is already in progress' });
  startTurn(id, text);
  return reply.code(202).send({ ok: true });
});

// The learner's header predictions for one hop: checked here, then sent to the tutor as a message.
app.post<{ Params: { id: string }; Body: { hop: number; guesses: Record<string, string>; reasoning?: string } }>(
  '/api/sessions/:id/predict',
  async (req, reply) => {
    const { id } = req.params;
    if (!store.getSession(id)) return reply.code(404).send({ error: 'Not found' });
    const pane = store.getPane(id);
    const walk = pane.trace?.source === 'sim'; // packet walks are checked here, no tutor turn
    if (!walk && isRunning(id)) return reply.code(409).send({ error: 'A reply is already in progress' });
    const result = checkPrediction(pane, req.body.hop, req.body.guesses ?? {});
    if (typeof result === 'string') return reply.code(400).send({ error: result });
    pane.predictions = [...(pane.predictions ?? []).filter((p) => p.hop !== result.hop), result];
    store.savePane(id, pane);
    broadcast(id)({ type: 'pane', pane: publicPane(pane) });
    if (!walk && me(req).owner) startTurn(id, predictionMessage(pane, result, req.body.reasoning?.trim() ?? ''));
    return { result };
  },
);

const incidentStart = (id: string) => incidentDefs().get(id)?.start;

// Incidents (SadServers-style): list per module, start (builds the broken lab), check, hint, give up, close.
app.get<{ Params: { module: string } }>('/api/course/modules/:module/incidents', async (req) => ({ incidents: listIncidents(req.params.module) }));
app.get('/api/incidents/summary', async () => incidentSummary());
app.post<{ Params: { id: string; action: string }; Body: { incident?: string } }>('/api/sessions/:id/incidents/:action', async (req, reply) => {
  const { id, action } = req.params;
  if (!store.getSession(id)) return reply.code(404).send({ error: 'Not found' });
  const pane = store.getPane(id);
  try {
    if (action === 'start') {
      if (typeof req.body?.incident !== 'string') return reply.code(400).send({ error: 'incident is required' });
      if (isClusterIncident(req.body.incident)) {
        const inc = await startClusterIncident(req.body.incident);
        const info = await getLab(inc.lab);
        pane.incident = inc;
        pane.lab = { id: inc.lab, title: info?.meta.title ?? inc.lab, node: incidentStart(inc.id) ?? 'controlplane', deployedAt: Date.now() };
      } else {
      const inc = startIncident(req.body.incident);
      const info = await getLab(inc.lab);
      const d = simDefs().get(inc.lab)!;
      const start = incidentStart(inc.id) ?? Object.keys(d.devices)[0];
      pane.incident = inc;
      pane.lab = { id: inc.lab, title: info?.meta.title ?? d.title, node: start, deployedAt: Date.now() };
      if (d.topology) pane.topology = d.topology;
      }
      pane.trace = undefined;
      pane.activeTab = 'lab';
    } else {
      if (!pane.incident) return reply.code(400).send({ error: 'No incident is running.' });
      if (action === 'check') pane.incident = await checkIncident(pane.incident);
      else if (action === 'hint') pane.incident = nextHint(pane.incident);
      else if (action === 'giveup') pane.incident = giveUp(pane.incident);
      else if (action === 'close') {
        if (pane.lab?.id === pane.incident.lab) pane.lab = undefined;
        pane.incident = undefined;
        pane.activeTab = 'incidents';
      } else return reply.code(404).send({ error: 'Unknown action' });
    }
  } catch (e) {
    if (e instanceof IncidentError) return reply.code(e.status).send({ error: e.message });
    throw e;
  }
  store.savePane(id, pane);
  broadcast(id)({ type: 'pane', pane: publicPane(pane) });
  return { ok: true, incident: pane.incident ?? null };
});

// Packet walk: send one packet through the running simulator lab and show every step on the lab's map.
app.post<{ Params: { id: string }; Body: { from?: string; to?: string; kind?: string; port?: number; clear?: boolean; predict?: boolean } }>(
  '/api/sessions/:id/lab/walk',
  async (req, reply) => {
    const { id } = req.params;
    if (!store.getSession(id)) return reply.code(404).send({ error: 'Not found' });
    const pane = store.getPane(id);
    const lab = pane.lab?.id;
    const def = lab ? simDefs().get(lab) : undefined;
    if (!lab || !def) return reply.code(400).send({ error: 'Open a simulator lab first.' });
    const b = req.body ?? {};
    const kind = b.kind === 'tcp' || b.kind === 'dns' ? b.kind : 'ping';
    if (typeof b.from !== 'string' || typeof b.to !== 'string' || !b.to.trim()) return reply.code(400).send({ error: 'Pick a device to send from and a destination.' });
    const port = kind === 'tcp' ? Math.trunc(Number(b.port)) : undefined;
    if (kind === 'tcp' && !(port! >= 1 && port! <= 65535)) return reply.code(400).send({ error: 'Give a TCP port from 1 to 65535.' });
    const r = simWalk(lab, { from: b.from, to: b.to, kind, port, clear: !!b.clear, predict: !!b.predict });
    if ('error' in r) return reply.code(400).send(r);
    if (def.topology) pane.topology = def.topology;
    pane.trace = r.trace;
    pane.predictions = [];
    pane.highlight = undefined;
    pane.activeTab = 'topology';
    store.savePane(id, pane);
    broadcast(id)({ type: 'pane', pane: publicPane(pane) });
    return { ok: true, summary: r.trace.summary, steps: r.trace.hops.length };
  },
);

app.post<{ Params: { id: string } }>('/api/sessions/:id/stop', async (req) => {
  stopTurn(req.params.id);
  return { ok: true };
});

// UI-side pane changes (tab switches) so a reload comes back to the same view.
app.post<{ Params: { id: string }; Body: Partial<Pick<PaneState, 'activeTab' | 'activeDiagram' | 'hop' | 'view'>> & { labNode?: string; dismissQuestion?: boolean; dismissPlan?: boolean } }>('/api/sessions/:id/pane', async (req, reply) => {
  if (!store.getSession(req.params.id)) return reply.code(404).send({ error: 'Not found' });
  const b = req.body ?? {};
  const tabs = ['read', 'board', 'topology', 'diagrams', 'progress', 'lab', 'practice', 'build', 'incidents', 'prove'];
  const views = ['physical', 'l2', 'l3', 'ospf'];
  if (b.activeTab !== undefined && !tabs.includes(b.activeTab)) return reply.code(400).send({ error: 'bad tab' });
  if (b.view !== undefined && !views.includes(b.view)) return reply.code(400).send({ error: 'bad view' });
  if (b.hop !== undefined && !(Number.isInteger(b.hop) && b.hop >= 0 && b.hop < 500)) return reply.code(400).send({ error: 'bad hop' });
  const pane = store.getPane(req.params.id);
  if (typeof b.labNode === 'string' && pane.lab) pane.lab.node = b.labNode.slice(0, 40);
  if (b.activeTab) pane.activeTab = b.activeTab;
  if (typeof b.activeDiagram === 'string' && pane.diagrams.some((d) => d.id === b.activeDiagram)) pane.activeDiagram = b.activeDiagram;
  if (typeof b.hop === 'number') pane.hop = b.hop;
  if (b.view) pane.view = b.view;
  // The learner put away the pinned question or the lesson plan strip.
  if (b.dismissQuestion) pane.question = undefined;
  if (b.dismissPlan) pane.plan = undefined;
  store.savePane(req.params.id, pane);
  return { ok: true };
});

// --- Build it: type a whole config from memory, checked line by line (practice/buildit.ts) ---
app.get<{ Querystring: { track?: string; module?: string } }>('/api/buildit', async (req) => ({
  drills: drillsFor(req.query.track ?? 'ccna', req.query.module ?? '').map((d) => {
    const m = drillMode(d.id);
    return { id: d.id, title: d.title, level: d.level ?? 3, device: d.device, mode: m.mode, mastered: m.mastered, best: m.best };
  }),
}));
app.get<{ Params: { id: string }; Querystring: { track?: string } }>('/api/buildit/drill/:id', async (req, reply) => {
  const d = drillById(req.query.track ?? 'ccna', req.params.id);
  if (!d) return reply.code(404).send({ error: 'Unknown drill' });
  const m = drillMode(d.id);
  return { ...drillView(d, m.mode), mastered: m.mastered, best: m.best };
});
app.post<{ Params: { id: string }; Body: { track?: string; config?: unknown; seconds?: unknown; mode?: unknown } }>('/api/buildit/drill/:id/check', async (req, reply) => {
  const b = req.body ?? {};
  const track = typeof b.track === 'string' ? b.track : 'ccna';
  const d = drillById(track, req.params.id);
  if (!d) return reply.code(404).send({ error: 'Unknown drill' });
  if (typeof b.config !== 'string' || b.config.length > 20000) return reply.code(400).send({ error: 'config must be a string of at most 20000 characters' });
  if (b.seconds !== undefined && !(typeof b.seconds === 'number' && Number.isFinite(b.seconds) && b.seconds >= 0 && b.seconds <= 36000))
    return reply.code(400).send({ error: 'seconds must be a number from 0 to 36000' });
  const mode: Mode = b.mode === 'hints' || b.mode === 'recall' || b.mode === 'timed' ? b.mode : drillMode(d.id).mode;
  const seconds = b.seconds === undefined ? undefined : Math.round(b.seconds as number);
  const r = checkDrill(d, b.config);
  recordDrill(track, d.id, mode, r.correct, seconds);
  return { ...r, solution: d.solution, mode, seconds, target_seconds: d.target_seconds ?? DEFAULT_TARGET, next: drillMode(d.id) };
});
// --- end Build it ---

// --- Today's practice: a daily mixed session across started modules (practice/daily.ts) ---
import { buildDaily, dueCount, dailyItem } from './practice/daily.js';
import { recordAttempt, checkAnswer } from './practice/engine.js';
const dailyTarget = (b: { track?: unknown; module?: unknown; itemId?: unknown }, reply: any) => {
  const fail = (status: number, error: string) => void reply.code(status).send({ error });
  const track = typeof b.track === 'string' ? b.track : 'ccna';
  if (!TRACKS.includes(track)) return fail(400, `Unknown track ${track}`);
  if (typeof b.module !== 'string' || typeof b.itemId !== 'string') return fail(400, 'module and itemId are required');
  const m = findModule(track, b.module)?.module;
  if (!m) return fail(404, 'Unknown module');
  const item = allItems(m).find((i) => i.id === b.itemId);
  if (!item) return fail(404, 'Unknown item');
  if (!dailyItem(item)) return fail(400, 'This item is not part of the daily session');
  return { track, m, item };
};
app.get<{ Querystring: { track?: string } }>('/api/daily', async (req) => {
  const { newDrill: _, ...d } = buildDaily(req.query.track ?? 'ccna');
  return d;
});
app.get<{ Querystring: { track?: string } }>('/api/daily/count', async (req) => ({ due: dueCount(req.query.track ?? 'ccna') }));
app.post<{ Body: { track?: unknown; module?: unknown; itemId?: unknown; answer?: unknown } }>('/api/daily/answer', async (req, reply) => {
  const t = dailyTarget(req.body ?? {}, reply);
  if (!t) return reply;
  const a = req.body.answer;
  if ((typeof a !== 'string' && typeof a !== 'number') || String(a).length > 5000) return reply.code(400).send({ error: 'answer is required' });
  // Free text: no tutor here; show the rubric and let the learner grade themselves via /api/daily/grade.
  if (t.item.type === 'free') return { rubric: t.item.rubric };
  const r = checkAnswer(t.item, a)!;
  recordAttempt(t.track, t.m.id, t.item.id, t.item.type === 'mcq' ? t.item.options?.[Number(a)] ?? String(a) : String(a), r.correct);
  return { correct: r.correct, expected: r.expected, explain: t.item.explain };
});
app.post<{ Body: { track?: unknown; module?: unknown; itemId?: unknown; correct?: unknown } }>('/api/daily/grade', async (req, reply) => {
  const t = dailyTarget(req.body ?? {}, reply);
  if (!t) return reply;
  if (t.item.type !== 'free') return reply.code(400).send({ error: 'Only free-text items are self-graded' });
  if (typeof req.body.correct !== 'boolean') return reply.code(400).send({ error: 'correct must be true or false' });
  recordAttempt(t.track, t.m.id, t.item.id, 'self-graded in daily practice', req.body.correct);
  return { ok: true };
});
// --- end Today's practice ---

// --- Speed drills: timed batches of subnetting arithmetic (practice/speed.ts) ---
import { SPEED_KINDS, BATCH, speedBatch, speedCheck, speedResult, speedKinds, speedBest } from './practice/speed.js';
const speedSeed = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 2 ** 31 ? v : null);
app.get('/api/speed', async () => ({ kinds: speedKinds() }));
app.get<{ Params: { kind: string } }>('/api/speed/:kind', async (req, reply) => {
  const k = SPEED_KINDS[req.params.kind];
  if (!k) return reply.code(404).send({ error: 'Unknown drill' });
  const seed = Math.floor(Math.random() * 2 ** 31);
  return { kind: req.params.kind, title: k.title, target: k.target, best: speedBest(req.params.kind), seed, items: speedBatch(req.params.kind, seed) };
});
app.post<{ Params: { kind: string }; Body: { seed?: unknown; i?: unknown; answer?: unknown } }>('/api/speed/:kind/check', async (req, reply) => {
  const b = req.body ?? {};
  if (!SPEED_KINDS[req.params.kind]) return reply.code(404).send({ error: 'Unknown drill' });
  const seed = speedSeed(b.seed);
  if (seed == null || typeof b.i !== 'number' || !Number.isInteger(b.i) || b.i < 0 || b.i >= BATCH || typeof b.answer !== 'string' || b.answer.length > 200)
    return reply.code(400).send({ error: 'Need seed, i (0-19) and answer' });
  return speedCheck(req.params.kind, seed, b.i, b.answer);
});
app.post<{ Params: { kind: string }; Body: { seed?: unknown; answers?: unknown; seconds?: unknown } }>('/api/speed/:kind/result', async (req, reply) => {
  const b = req.body ?? {};
  if (!SPEED_KINDS[req.params.kind]) return reply.code(404).send({ error: 'Unknown drill' });
  const seed = speedSeed(b.seed);
  if (seed == null || !Array.isArray(b.answers) || b.answers.length > BATCH || !b.answers.every((a) => typeof a === 'string' && a.length <= 200) || typeof b.seconds !== 'number' || !(b.seconds >= 0 && b.seconds <= 36000))
    return reply.code(400).send({ error: 'Need seed, answers (up to 20 strings) and seconds' });
  return speedResult(req.params.kind, seed, b.answers as string[], b.seconds);
});
// --- end Speed drills ---

// Real labs (containerlab via the host helper). All of these report "unavailable" without the helper.
app.get('/api/labs', async () => {
  if (!labsAvailable()) return { available: false, labs: [] };
  try {
    return { available: true, labs: await listLabs() };
  } catch (e: any) {
    return { available: false, error: String(e?.message ?? e), labs: [] };
  }
});

app.post<{ Params: { id: string }; Body: { lab: string; reset?: boolean; rebuild?: boolean } }>('/api/sessions/:id/lab/deploy', async (req, reply) => {
  const { id } = req.params;
  if (!store.getSession(id)) return reply.code(404).send({ error: 'Not found' });
  const info = await getLab(req.body.lab).catch(() => undefined);
  if (!info) return reply.code(404).send({ error: 'No such lab' });
  // A running lab is reused (the learner's config is kept) unless a reset is asked for.
  const states = Object.values(info.nodes);
  const isUp = states.length > 0 && states.every((s) => s === 'running');
  let res: { ok: boolean; nodes?: Record<string, string>; error?: string; output?: string } = { ok: true, nodes: info.nodes };
  if (!isUp || req.body.reset || req.body.rebuild) {
    res = await deployLab(info.id, !!req.body.rebuild || (!!req.body.reset && info.meta.engine === 'kind'));
    if (!res.ok) return reply.code(500).send({ error: res.error ?? 'Deploy failed', output: res.output });
  }
  const pane = store.getPane(id);
  const same = pane.lab?.id === info.id;
  const taskItem = pane.practice?.item?.type === 'lab' && pane.practice.item.lab === info.id ? pane.practice.item : undefined;
  const startNode = taskItem?.start && info.meta.nodes[taskItem.start] ? taskItem.start : undefined;
  pane.lab = { id: info.id, title: info.meta.title, node: startNode ?? (same ? pane.lab!.node : Object.keys(info.meta.nodes)[0]), task: same ? pane.lab!.task : undefined, deployedAt: isUp && !req.body.reset && same ? pane.lab!.deployedAt ?? Date.now() : Date.now() };
  if (info.meta.topology) pane.topology = info.meta.topology;
  pane.trace = undefined;
  pane.activeTab = 'lab';
  store.savePane(id, pane);
  broadcast(id)({ type: 'pane', pane: publicPane(pane) });
  return { ok: true, nodes: res.nodes };
});

app.post<{ Params: { id: string } }>('/api/sessions/:id/lab/destroy', async (req, reply) => {
  const pane = store.getPane(req.params.id);
  if (!pane.lab) return reply.code(400).send({ error: 'No lab open' });
  const res = await destroyLab(pane.lab.id);
  if (!res.ok) return reply.code(500).send({ error: res.error ?? 'Destroy failed', output: res.output });
  pane.lab.deployedAt = undefined;
  store.savePane(req.params.id, pane);
  broadcast(req.params.id)({ type: 'pane', pane: publicPane(pane) });
  return { ok: true };
});

// Wireless controller web GUI (simulator labs): read the controller, apply changes as its CLI lines.
app.get<{ Params: { lab: string; node: string } }>('/api/labs/:lab/nodes/:node/wlc', async (req, reply) => {
  const r = wlcView(req.params.lab, req.params.node);
  return 'error' in r ? reply.code(404).send(r) : r;
});
app.post<{ Params: { lab: string; node: string }; Body: { lines?: string[] } }>('/api/labs/:lab/nodes/:node/wlc', async (req, reply) => {
  if (!Array.isArray(req.body?.lines)) return reply.code(400).send({ error: 'lines is required' });
  const r = wlcApply(req.params.lab, req.params.node, req.body.lines);
  return 'view' in r ? r : reply.code(404).send(r);
});

// Automation host (simulator labs): its files, and the lab network for Python's requests and netmiko.
type NodeP = { Params: { lab: string; node: string } };
const sendOr = (reply: any, r: any) => ('error' in r && r.error && !('status' in r) ? reply.code(400).send(r) : r);
app.get<NodeP>('/api/labs/:lab/nodes/:node/files', async (req, reply) => sendOr(reply, devFiles(req.params.lab, req.params.node)));
app.put<NodeP & { Body: { name?: string; content?: string | null } }>('/api/labs/:lab/nodes/:node/files', async (req, reply) => {
  const { name, content } = req.body ?? {};
  if (typeof name !== 'string' || (content !== null && typeof content !== 'string')) return reply.code(400).send({ error: 'name and content are required' });
  return sendOr(reply, devSave(req.params.lab, req.params.node, name, content));
});
app.post<NodeP & { Body: { method?: string; url?: string; headers?: Record<string, string>; body?: string; user?: string } }>('/api/labs/:lab/nodes/:node/py/http', async (req, reply) => {
  const b = req.body ?? {};
  if (typeof b.url !== 'string') return reply.code(400).send({ error: 'url is required' });
  return sendOr(reply, devHttp(req.params.lab, req.params.node, { method: String(b.method ?? 'GET'), url: b.url, headers: b.headers ?? {}, body: typeof b.body === 'string' ? b.body : undefined, user: typeof b.user === 'string' ? b.user : undefined }));
});
app.post<NodeP & { Body: { host?: string; username?: string; password?: string; commands?: string[]; config?: boolean } }>('/api/labs/:lab/nodes/:node/py/ssh', async (req, reply) => {
  const b = req.body ?? {};
  if (typeof b.host !== 'string' || !Array.isArray(b.commands)) return reply.code(400).send({ error: 'host and commands are required' });
  const r = devSsh(req.params.lab, req.params.node, { host: b.host, username: String(b.username ?? ''), password: String(b.password ?? ''), commands: b.commands, config: !!b.config });
  return 'output' in r ? r : { error: r.error }; // a login failure is the script's exception, not an HTTP error
});

// Browser terminal <-> node shell. Text frames are keystrokes; JSON {"resize":[cols,rows]} resizes.
app.get<{ Params: { lab: string; node: string }; Querystring: { cols?: string; rows?: string } }>(
  '/api/labs/:lab/nodes/:node/shell',
  { websocket: true },
  (socket, req) => {
    const { lab, node } = req.params;
    const size = { cols: Number(req.query.cols) || 100, rows: Number(req.query.rows) || 30 };
    const shell = openShell(lab, node, size, {
      data: (b) => socket.readyState === socket.OPEN && socket.send(b),
      exit: (info) => {
        if (socket.readyState === socket.OPEN) {
          socket.send(JSON.stringify({ exit: info }));
          socket.close();
        }
      },
    });
    socket.on('message', store.bindUser((m: Buffer, isBinary: boolean) => {
      if (!isBinary) {
        const s = m.toString('utf8');
        if (s.startsWith('{"resize"')) {
          try {
            const [c, r] = JSON.parse(s).resize;
            shell.resize(c, r);
          } catch {}
          return;
        }
      }
      shell.write(m);
    }));
    socket.on('close', () => shell.close());
  },
);

app.get<{ Querystring: { track?: string } }>('/api/concepts', async (req) => store.listConcepts(req.query.track));
app.get<{ Querystring: { track?: string } }>('/api/review', async (req) => store.dueConcepts(req.query.track ?? 'ccna'));

app.get<{ Params: { id: string } }>('/api/sessions/:id/events', { websocket: true }, (socket, req) => {
  const { id } = req.params;
  if (!store.getSession(id)) return socket.close(4404, 'Not found'); // only your own sessions
  if (!subs.has(id)) subs.set(id, new Set());
  subs.get(id)!.add(socket);
  socket.on('close', () => subs.get(id)?.delete(socket));
});

// Serve the built web app.
const webDir = process.env.LABPANE_WEB ?? path.resolve('../web/dist');
if (existsSync(webDir)) {
  await app.register(fastifyStatic, { root: webDir });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
    return reply.sendFile('index.html');
  });
}

const port = Number(process.env.PORT ?? 3100);
await app.listen({ port, host: process.env.HOST ?? '0.0.0.0' });
