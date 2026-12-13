import { test } from 'node:test';
import assert from 'node:assert/strict';
import { taskNode } from './practice/labnode.js';

test('lab tasks open on the device the learner starts on', () => {
  const nodes = ['R1', 'SW1', 'SW2', 'PC1', 'PC2', 'CORE'];
  const hosts = ['PC1', 'PC2'];
  assert.equal(taskNode('From PC1 ping PC2. Then on SW1 find the port.', [{ node: 'SW1' }], nodes, undefined, hosts), 'PC1');
  assert.equal(taskNode('Make R1 take its time from CORE (10.1.1.2) with NTP.', [{ node: 'R1' }], nodes, undefined, hosts), 'R1');
  assert.equal(taskNode("Document SW1's links: description to SW2 on G0/1.", [{ node: 'SW1' }], nodes, undefined, hosts), 'SW1');
  assert.equal(taskNode('PC3 is on SW2. Fix it on SW1.', [{ node: 'SW1' }, { node: 'PC1' }], nodes, undefined, hosts), 'SW1');
  assert.equal(taskNode('Create VLAN 30 on SW1 through the API.', [{ node: 'SW1' }], nodes, 'PC1', hosts), 'PC1');
  assert.equal(taskNode('No device named here.', [{ node: 'SW2' }], nodes, undefined, hosts), 'SW2');
});
