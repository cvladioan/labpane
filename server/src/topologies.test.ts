import { test } from 'node:test';
import assert from 'node:assert/strict';
import { builtinTopologies, ccnaReference } from './topologies.js';

for (const t of Object.values(builtinTopologies)) {
  test(`${t.id}: links and areas point at real devices and interfaces`, () => {
    const nodes = new Map(t.nodes.map((n) => [n.id, n]));
    assert.equal(nodes.size, t.nodes.length, 'duplicate node id');
    assert.equal(new Set(t.links.map((l) => l.id)).size, t.links.length, 'duplicate link id');
    for (const l of t.links) {
      for (const [id, ifName] of [[l.a, l.aIf], [l.b, l.bIf]] as const) {
        const n = nodes.get(id);
        assert.ok(n, `${l.id}: no node ${id}`);
        // A router port carrying subinterfaces (G0/0.10, G0/0.20) counts as present.
        if (ifName) assert.ok(n.interfaces?.some((i) => i.name === ifName || i.name.startsWith(`${ifName}.`)), `${l.id}: ${id} has no ${ifName}`);
      }
    }
    for (const a of t.areas ?? []) for (const id of a.nodes) assert.ok(nodes.has(id), `area ${a.id}: no node ${id}`);
  });
}

test('variants keep the reference names and addresses', () => {
  const ref = new Map(ccnaReference.nodes.map((n) => [n.id, n.interfaces?.map((i) => i.ip).filter(Boolean)]));
  // Only the variants built on the reference lab (they contain all its devices).
  const variants = Object.values(builtinTopologies).filter((t) => ccnaReference.nodes.every((n) => t.nodes.some((m) => m.id === n.id)));
  assert.ok(variants.length >= 6);
  for (const t of variants) {
    for (const [id, ips] of ref) assert.deepEqual(t.nodes.find((n) => n.id === id)?.interfaces?.map((i) => i.ip).filter(Boolean).slice(0, ips?.length), ips, `${t.id}: ${id} changed`);
  }
});
