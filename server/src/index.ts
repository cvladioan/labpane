import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { WebSocket } from 'ws';
import * as store from './db.js';
import { runTurn, stopTurn, isRunning } from './tutor.js';
import type { PaneState, ServerEvent } from './types.js';
import { publicPane, checkPrediction, predictionMessage } from './pane.js';
import { labsAvailable, listLabs, getLab, deployLab, destroyLab, openShell } from './labs.js';

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' } });
await app.register(websocket);

// Optional HTTP basic auth (user "labpane"), for when the port is reachable beyond localhost.
const password = process.env.LABPANE_PASSWORD;
if (password) {
  const expected = Buffer.from('Basic ' + Buffer.from(`labpane:${password}`).toString('base64'));
  app.addHook('onRequest', async (req, reply) => {
    const got = Buffer.from(req.headers.authorization ?? '');
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) {
      reply.header('WWW-Authenticate', 'Basic realm="labpane"').code(401).send('Login required');
    }
  });
}

// Browser subscribers per session.
const subs = new Map<string, Set<WebSocket>>();
const broadcast = (sessionId: string) => (ev: ServerEvent) => {
  const data = JSON.stringify(ev);
  for (const ws of subs.get(sessionId) ?? []) if (ws.readyState === ws.OPEN) ws.send(data);
};

const TRACKS = ['ccna'];

app.get('/api/health', async () => ({ ok: true }));

app.get('/api/sessions', async () => store.listSessions());

app.post<{ Body: { track?: string; title?: string } }>('/api/sessions', async (req, reply) => {
  const track = req.body?.track ?? 'ccna';
  if (!TRACKS.includes(track)) return reply.code(400).send({ error: `Unknown track ${track}` });
  const title = req.body?.title?.trim() || `New ${track.toUpperCase()} session`;
  const s = store.createSession(randomUUID(), title, track);
  return { id: s.id, title: s.title, track: s.track, created_at: s.created_at, updated_at: s.updated_at };
});

app.get<{ Params: { id: string } }>('/api/sessions/:id', async (req, reply) => {
  const s = store.getSession(req.params.id);
  if (!s) return reply.code(404).send({ error: 'Not found' });
  return {
    session: { id: s.id, title: s.title, track: s.track, created_at: s.created_at, updated_at: s.updated_at },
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
  if (store.getMessages(id).length === 0) store.renameSession(id, text.slice(0, 60));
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
    if (isRunning(id)) return reply.code(409).send({ error: 'A reply is already in progress' });
    const pane = store.getPane(id);
    const result = checkPrediction(pane, req.body.hop, req.body.guesses ?? {});
    if (typeof result === 'string') return reply.code(400).send({ error: result });
    pane.predictions = [...(pane.predictions ?? []).filter((p) => p.hop !== result.hop), result];
    store.savePane(id, pane);
    broadcast(id)({ type: 'pane', pane: publicPane(pane) });
    startTurn(id, predictionMessage(pane, result, req.body.reasoning?.trim() ?? ''));
    return { result };
  },
);

app.post<{ Params: { id: string } }>('/api/sessions/:id/stop', async (req) => {
  stopTurn(req.params.id);
  return { ok: true };
});

// UI-side pane changes (tab switches) so a reload comes back to the same view.
app.post<{ Params: { id: string }; Body: Partial<Pick<PaneState, 'activeTab' | 'activeDiagram' | 'hop' | 'view'>> & { labNode?: string } }>('/api/sessions/:id/pane', async (req, reply) => {
  if (!store.getSession(req.params.id)) return reply.code(404).send({ error: 'Not found' });
  const b = req.body ?? {};
  const tabs = ['topology', 'diagrams', 'progress', 'lab'];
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
  store.savePane(req.params.id, pane);
  return { ok: true };
});

// Real labs (containerlab via the host helper). All of these report "unavailable" without the helper.
app.get('/api/labs', async () => {
  if (!labsAvailable()) return { available: false, labs: [] };
  try {
    return { available: true, labs: await listLabs() };
  } catch (e: any) {
    return { available: false, error: String(e?.message ?? e), labs: [] };
  }
});

app.post<{ Params: { id: string }; Body: { lab: string; reset?: boolean } }>('/api/sessions/:id/lab/deploy', async (req, reply) => {
  const { id } = req.params;
  if (!store.getSession(id)) return reply.code(404).send({ error: 'Not found' });
  const info = await getLab(req.body.lab).catch(() => undefined);
  if (!info) return reply.code(404).send({ error: 'No such lab' });
  // A running lab is reused (the learner's config is kept) unless a reset is asked for.
  const states = Object.values(info.nodes);
  const isUp = states.length > 0 && states.every((s) => s === 'running');
  let res: { ok: boolean; nodes?: Record<string, string>; error?: string; output?: string } = { ok: true, nodes: info.nodes };
  if (!isUp || req.body.reset) {
    res = await deployLab(info.id);
    if (!res.ok) return reply.code(500).send({ error: res.error ?? 'Deploy failed', output: res.output });
  }
  const pane = store.getPane(id);
  const same = pane.lab?.id === info.id;
  pane.lab = { id: info.id, title: info.meta.title, node: same ? pane.lab!.node : Object.keys(info.meta.nodes)[0], task: same ? pane.lab!.task : undefined, deployedAt: isUp && !req.body.reset && same ? pane.lab!.deployedAt ?? Date.now() : Date.now() };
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
    socket.on('message', (m: Buffer, isBinary: boolean) => {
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
    });
    socket.on('close', () => shell.close());
  },
);

app.get<{ Querystring: { track?: string } }>('/api/concepts', async (req) => store.listConcepts(req.query.track));
app.get<{ Querystring: { track?: string } }>('/api/review', async (req) => store.dueConcepts(req.query.track ?? 'ccna'));

app.get<{ Params: { id: string } }>('/api/sessions/:id/events', { websocket: true }, (socket, req) => {
  const { id } = req.params;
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
