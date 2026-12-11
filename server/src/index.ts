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
    pane: JSON.parse(s.pane) as PaneState,
    running: isRunning(s.id),
  };
});

app.patch<{ Params: { id: string }; Body: { title: string } }>('/api/sessions/:id', async (req) => {
  store.renameSession(req.params.id, req.body.title);
  return { ok: true };
});

app.delete<{ Params: { id: string } }>('/api/sessions/:id', async (req) => {
  stopTurn(req.params.id);
  store.deleteSession(req.params.id);
  return { ok: true };
});

app.post<{ Params: { id: string }; Body: { text: string; hintsUsed?: number } }>('/api/sessions/:id/messages', async (req, reply) => {
  const { id } = req.params;
  const text = req.body?.text?.trim();
  if (!text) return reply.code(400).send({ error: 'Empty message' });
  if (!store.getSession(id)) return reply.code(404).send({ error: 'Not found' });
  if (isRunning(id)) return reply.code(409).send({ error: 'A reply is already in progress' });
  // Title new sessions from their first message.
  if (store.getMessages(id).length === 0) store.renameSession(id, text.slice(0, 60));
  const hintsUsed = Math.max(0, Math.min(10, Number(req.body.hintsUsed) || 0));
  runTurn(id, text, broadcast(id), hintsUsed).catch((e) => {
    app.log.error(e);
    broadcast(id)({ type: 'turn_end', error: String(e?.message ?? e) });
  });
  return reply.code(202).send({ ok: true });
});

app.post<{ Params: { id: string } }>('/api/sessions/:id/stop', async (req) => {
  stopTurn(req.params.id);
  return { ok: true };
});

// UI-side pane changes (tab switches) so a reload comes back to the same view.
app.post<{ Params: { id: string }; Body: Partial<Pick<PaneState, 'activeTab' | 'activeDiagram' | 'view'>> }>('/api/sessions/:id/pane', async (req) => {
  const pane = store.getPane(req.params.id);
  if (req.body.activeTab) pane.activeTab = req.body.activeTab;
  if (req.body.activeDiagram) pane.activeDiagram = req.body.activeDiagram;
  if (req.body.view && ['physical', 'l2', 'l3'].includes(req.body.view)) pane.view = req.body.view;
  store.savePane(req.params.id, pane);
  return { ok: true };
});

app.get<{ Querystring: { track?: string } }>('/api/concepts', async (req) => store.listConcepts(req.query.track));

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
