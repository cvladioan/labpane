// Packet walk: the simulator explains every step a packet takes, and where and why it stops.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simDeploy, simWalk } from './sim/labs.js';

const walkOf = (lab: string, req: Parameters<typeof simWalk>[1]) => {
  assert.ok(simDeploy(lab).ok);
  const r = simWalk(lab, req);
  if ('error' in r) throw new Error(r.error);
  return r.trace;
};

test('walk: a ping across a switch explains ARP, MAC learning and flooding, and every step is on a link of the map', () => {
  const t = walkOf('sw-vlans', { from: 'PC1', to: '192.168.1.13', kind: 'ping', clear: true });
  assert.equal(t.ok, true);
  assert.equal(t.source, 'sim');
  const text = t.hops.map((h) => h.action + ' ' + (h.note ?? '')).join('\n');
  assert.match(text, /broadcasts an ARP request/);
  assert.match(text, /learns the source MAC/);
  assert.match(text, /floods it out every other port/);
  assert.match(text, /finds \S+ in its MAC table/);
  assert.match(text, /ignored them/); // the flooded copies to the other PCs are folded into a note
  for (const h of t.hops) if (h.egress) assert.ok(h.link, `step at ${h.at} out ${h.egress} has no link`);
  assert.equal(t.hops[t.hops.length - 1].end, 'delivered');
  assert.equal(t.hops[t.hops.length - 1].headers.payload, 'ICMP echo reply');
});

test('walk: a router rewrites the frame and lowers TTL; the route and the ACL line are named', () => {
  const t = walkOf('dns-broken', { from: 'PC1', to: '10.2.2.80', kind: 'ping', clear: true });
  assert.equal(t.ok, true);
  const atR1 = t.hops.filter((h) => h.at === 'R1' && h.headers.l3?.proto === 'ICMP' && h.headers.l3.dstIp === '10.2.2.80');
  assert.ok(atR1.length);
  assert.equal(atR1[0].headers.l3!.ttl, 127);
  assert.equal(atR1[0].decidedBy?.table, 'Routing table');
  assert.ok(atR1[0].tableUpdates?.some((u) => u.table === 'ACL TO-SERVERS' && u.op === 'hit'));
});

test('walk: a blocked DNS lookup stops at R1 with the implicit deny, and retries stop after a real drop', () => {
  const t = walkOf('dns-broken', { from: 'PC1', to: 'www.lab.local', kind: 'dns', clear: true });
  assert.equal(t.ok, false);
  assert.match(t.summary!, /^It failed at R1\. Outbound ACL TO-SERVERS/);
  assert.match(t.summary!, /implicit "deny any"/);
  assert.ok(!t.hops.some((h) => /^Try 2/.test(h.action)));
});

test('walk: predict mode marks a few steps with fields the learner can know', () => {
  const t = walkOf('dns-broken', { from: 'PC1', to: '10.2.2.80', kind: 'ping', clear: true, predict: true });
  const marked = t.hops.filter((h) => h.predict?.length);
  assert.ok(marked.length >= 2 && marked.length <= 6, `marked ${marked.length}`);
  assert.ok(marked.every((h) => h.predict!.includes('l3.ttl')));
});

test('walk: names are resolved first, bad input gives a clear error', () => {
  assert.ok(simDeploy('dns-lab').ok);
  const r = simWalk('dns-lab', { from: 'R1', to: 'nosuch.lab.local', kind: 'ping' });
  assert.ok('error' in r && /no DNS server|could not resolve/.test(r.error));
  const r2 = simWalk('dns-lab', { from: 'XX', to: '10.2.2.80', kind: 'ping' });
  assert.ok('error' in r2);
});

// The answers of the walk exercises in ch12-labs (w1-w6) must stay true for the labs as shipped.
test('walk exercises: each broken lab stops the packet where the exercises say', () => {
  let t = walkOf('sw-trunk-broken', { from: 'PC1', to: '192.168.10.12', kind: 'ping', clear: true });
  assert.match(t.summary!, /^It failed at SW2\. SW2 drops it: a frame tagged for VLAN 10 arrived on access port Gi0\/1/);
  t = walkOf('capstone-broken', { from: 'PC10', to: '10.2.2.10', kind: 'ping', clear: true });
  assert.match(t.summary!, /^It failed at R1\. .*no subinterface on Gi0\/0 is set for VLAN 10/);
  t = walkOf('sw-roas', { from: 'PC1', to: '192.168.20.12', kind: 'ping', clear: true });
  assert.match(t.summary!, /^It failed at SW1\. .*goes nowhere/);
  t = walkOf('nat-broken', { from: 'PC1', to: '8.8.8.8', kind: 'ping', clear: true });
  const out = t.hops.find((h) => h.at === 'R1' && h.egress && h.headers.l3?.dstIp === '8.8.8.8');
  assert.equal(out?.headers.l3?.srcIp, '192.168.1.11');
  assert.ok(t.hops.some((h) => h.at === 'WEB' && h.headers.payload === 'ICMP echo reply'));
  assert.match(t.summary!, /^It failed at ISP\. .*no route for 192\.168\.1\.11/);
  t = walkOf('dns-broken', { from: 'PC1', to: '10.2.2.80', kind: 'ping', clear: true });
  const atWeb = t.hops.find((h) => h.at === 'R1' && h.headers.l3?.dstIp === '10.2.2.80' && h.headers.l3.proto === 'ICMP');
  assert.equal(atWeb?.headers.l3?.srcIp, '192.168.10.10');
  assert.equal(atWeb?.headers.l3?.ttl, 127);
});
