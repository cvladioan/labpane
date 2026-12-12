import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.LABPANE_DATA = mkdtempSync(path.join(tmpdir(), 'lp-search-'));
const { searchCourse } = await import('./practice/search.js');

test('topic search finds the module that teaches a topic', () => {
  assert.equal(searchCourse('ccna', 'dhcp snooping')[0].module, 'ch09-l2sec');
  assert.equal(searchCourse('ccna', 'hsrp')[0].module, 'ch08-fhrp');
  assert.equal(searchCourse('ccna', 'vlsm')[0].module, 'ch02-vlsm');
  assert.equal(searchCourse('ccna', 'ospf dr')[0].module, 'ch07-rid-dr');
});

test('topic search matches word starts loosely, not inside other words', () => {
  assert.ok(searchCourse('ccna', 'subnetting').some((h) => h.module.startsWith('ch02-')));
  // "dr" must not match "address" everywhere
  for (const h of searchCourse('ccna', 'dr')) assert.match(h.snippet + ' ' + h.title, /(^|[^a-z0-9])dr/i, h.module);
  assert.deepEqual(searchCourse('ccna', 'x'), []);
  assert.deepEqual(searchCourse('ccna', 'zzzqqq'), []);
});
