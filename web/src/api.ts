import type { ChatMessage, Concept, PaneState, PredictionResult, ServerEvent } from './types';

export interface LabInfo {
  id: string;
  meta: { id: string; track: string; title: string; description: string; cli?: string; nodes: Record<string, { kind: string; shell: string[] }> };
  nodes: Record<string, string>;
}

export interface SessionInfo {
  id: string;
  title: string;
  track: string;
  created_at: string;
  updated_at: string;
}

async function j<T>(res: Response): Promise<T> {
  if (res.status === 401) window.dispatchEvent(new Event('labpane:unauthorized'));
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.json();
}

const json = (body: unknown) => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export const api = {
  logout: () => fetch('/api/auth/logout', { method: 'POST' }).then(() => window.dispatchEvent(new Event('labpane:unauthorized'))),
  sessions: () => fetch('/api/sessions').then(j<SessionInfo[]>),
  create: (track = 'ccna') => fetch('/api/sessions', { method: 'POST', ...json({ track }) }).then(j<SessionInfo>),
  get: (id: string) =>
    fetch(`/api/sessions/${id}`).then(j<{ session: SessionInfo; messages: ChatMessage[]; pane: PaneState; running: boolean }>),
  rename: (id: string, title: string) => fetch(`/api/sessions/${id}`, { method: 'PATCH', ...json({ title }) }).then(j),
  remove: (id: string) => fetch(`/api/sessions/${id}`, { method: 'DELETE' }).then(j),
  send: (id: string, text: string) => fetch(`/api/sessions/${id}/messages`, { method: 'POST', ...json({ text }) }).then(j),
  stop: (id: string) => fetch(`/api/sessions/${id}/stop`, { method: 'POST' }).then(j),
  labs: () => fetch('/api/labs').then(j<{ available: boolean; labs: LabInfo[]; error?: string }>),
  labDeploy: (id: string, lab: string, reset = false) => fetch(`/api/sessions/${id}/lab/deploy`, { method: 'POST', ...json({ lab, reset }) }).then(j),
  labDestroy: (id: string) => fetch(`/api/sessions/${id}/lab/destroy`, { method: 'POST', ...json({}) }).then(j),
  setPane: (id: string, patch: Partial<Pick<PaneState, 'activeTab' | 'activeDiagram' | 'hop' | 'view'>> & { labNode?: string }) =>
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
