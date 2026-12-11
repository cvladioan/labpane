import type { HeaderFields, PaneState, PredictionResult } from './types.js';

/** The pane as the browser may see it: an open fault's answer stays on the server. */
export function publicPane(p: PaneState): PaneState {
  if (!p.fault || p.fault.status !== 'open') return p;
  const { answer: _hidden, ...fault } = p.fault;
  return { ...p, fault };
}

export function getField(h: HeaderFields | undefined, path: string): string | undefined {
  if (!h) return undefined;
  const v = path.split('.').reduce<any>((o, k) => (o == null ? undefined : o[k]), h);
  return v == null || v === '' ? undefined : String(v);
}

const EMPTY = new Set(['', 'none', 'no', 'untagged', 'n/a', '-', 'null', 'no tag', 'notag']);

/** Loose comparison so "0000.0a00.0011", "00:00:0a:00:00:11" and "0000:0a00:0011" all match. */
export function normalize(path: string, v: string | undefined): string {
  let s = (v ?? '').trim().toLowerCase();
  if (EMPTY.has(s)) return '';
  if (path.endsWith('Mac')) {
    if (s.startsWith('broadcast')) return 'broadcast';
    s = s.replace(/[^0-9a-f]/g, '');
    if (s === 'f'.repeat(12)) return 'broadcast';
  } else if (path.endsWith('vlan')) {
    s = s.replace(/^vlan\s*/, '').replace(/\s+/g, '');
  } else if (path.endsWith('Ip')) {
    s = s.replace(/\/\d+$/, '').replace(/\s+/g, '');
  } else {
    s = s.replace(/\s+/g, ' ');
  }
  if (s === 'broadcast' || s === 'ffff.ffff.ffff') return 'broadcast';
  return s;
}

export function checkPrediction(p: PaneState, hop: number, guesses: Record<string, string>): PredictionResult | string {
  const h = p.trace?.hops[hop];
  if (!h) return 'No such hop in the current trace.';
  const paths = (h.predict ?? Object.keys(guesses)).filter((path) => Object.hasOwn(LABEL, path));
  if (!paths.length) return 'Nothing to check at this hop.';
  const fields = paths.map((path) => {
    const actual = getField(h.headers, path) ?? '';
    const guess = guesses[path] ?? '';
    return { path, guess, actual, ok: normalize(path, guess) === normalize(path, actual) };
  });
  return { hop, fields };
}

const LABEL: Record<string, string> = {
  'l2.srcMac': 'src MAC', 'l2.dstMac': 'dst MAC', 'l2.vlan': 'VLAN tag', 'l2.etherType': 'EtherType',
  'l3.srcIp': 'src IP', 'l3.dstIp': 'dst IP', 'l3.ttl': 'TTL', 'l3.proto': 'protocol',
  'l4.srcPort': 'src port', 'l4.dstPort': 'dst port', 'l4.flags': 'flags', payload: 'payload',
};

export function predictionMessage(p: PaneState, r: PredictionResult, reasoning: string): string {
  const h = p.trace!.hops[r.hop];
  const right = r.fields.filter((f) => f.ok).length;
  const lines = r.fields.map((f) => `- ${LABEL[f.path] ?? f.path}: guessed "${f.guess || 'none'}" ${f.ok ? 'correct' : `wrong (actual "${f.actual || 'none'}")`}`);
  return `[prediction] Hop ${r.hop + 1} (${h.at}) of "${p.trace!.title}": ${right}/${r.fields.length} right.\n${lines.join('\n')}${reasoning ? `\nMy reasoning: ${reasoning}` : ''}\n(Grade the concept this hop tests now: ${right === r.fields.length ? 'all right' : 'any wrong field = again'}. The inspector now shows the real values, so don't quiz me on them.)`;
}
