import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPrediction, publicPane } from './pane.js';
import type { PaneState } from './types.js';

const pane: PaneState = {
  activeTab: 'topology',
  diagrams: [],
  trace: {
    id: 't',
    title: 'x',
    hops: [{ at: 'SW2', action: '', headers: { l2: { srcMac: '0000.0a00.0011', dstMac: 'ffff.ffff.ffff' }, l3: { ttl: 63 } }, predict: ['l2.srcMac', 'l2.dstMac', 'l2.vlan', 'l3.ttl'] }],
  },
  fault: { id: 'f', symptom: 's', status: 'open', guesses: [], answer: { nodes: ['SW1'], links: [], explanation: 'secret' } },
};

test('predictions compare loosely: MAC formats, broadcast, untagged, TTL', () => {
  const r = checkPrediction(pane, 0, { 'l2.srcMac': '00:00:0A:00:00:11', 'l2.dstMac': 'broadcast', 'l2.vlan': 'untagged', 'l3.ttl': ' 63 ' });
  assert.ok(typeof r !== 'string');
  assert.deepEqual(r.fields.map((f) => f.ok), [true, true, true, true]);
  const bad = checkPrediction(pane, 0, { 'l2.vlan': '10' });
  assert.ok(typeof bad !== 'string');
  assert.equal(bad.fields.find((f) => f.path === 'l2.vlan')!.ok, false);
});

test('an open fault never reaches the browser with its answer', () => {
  assert.equal(publicPane(pane).fault!.answer, undefined);
  assert.equal(publicPane({ ...pane, fault: { ...pane.fault!, status: 'solved' } }).fault!.answer!.explanation, 'secret');
});
