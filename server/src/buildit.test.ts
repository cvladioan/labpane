import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
process.env.LABPANE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'lp-bi-'));
const { loadDrills, checkDrill, lineMatch, parseConfig } = await import('./practice/buildit.js');

test('abbreviations and interface names match', () => {
  assert.ok(lineMatch('switchport mode access', 'sw mo acc'));
  assert.ok(lineMatch('interface gigabitethernet0/1', 'int g0/1'));
  assert.ok(!lineMatch('switchport access vlan 10', 'switchport access vlan 20'));
});

test('blocks, ranges, prompts and global lines are parsed', () => {
  const p = parseConfig('SW1(config)#int range gi0/1 - 2\nSW1(config-if-range)# sw mode acc\nhostname X\nvlan 10\n name A');
  assert.deepEqual(p.blocks.map((b) => b.header), ['interface gi0/1', 'interface gi0/2', 'vlan 10']);
  assert.deepEqual(p.blocks[0].lines, ['sw mode acc']);
  assert.deepEqual(p.global, ['hostname X']);
});

test('every drill: its solution passes, an empty config fails, ids are unique', () => {
  const drills = loadDrills('ccna');
  assert.ok(drills.length > 0);
  const ids = new Set<string>();
  for (const d of drills) {
    assert.ok(!ids.has(d.id), `duplicate id ${d.id}`);
    ids.add(d.id);
    assert.ok(d.require.length > 0 && d.spec && d.solution && d.hints.length, `${d.id} incomplete`);
    const r = checkDrill(d, d.solution);
    assert.ok(r.correct, `${d.id} solution fails: ${JSON.stringify(r)}`);
    assert.ok(!checkDrill(d, '').correct, `${d.id} passes empty`);
  }
});

// API: boots the real server (auth off, mock tutor, throwaway data dir) and calls the Build it routes.
test('build-it API: list, safe view, check validation and recording', async (t) => {
  const { spawn } = await import('node:child_process');
  const port = 3300 + Math.floor(Math.random() * 500);
  const env = { ...process.env, LABPANE_AUTH: 'off', LABPANE_MOCK: '1', LABPANE_DATA: mkdtempSync(path.join(os.tmpdir(), 'lp-bi-api-')), PORT: String(port), HOST: '127.0.0.1', LOG_LEVEL: 'warn' };
  const srv = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { env, stdio: 'ignore' });
  t.after(() => srv.kill());
  const base = `http://127.0.0.1:${port}/api`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/health`)).ok) break; } catch { /* not up yet */ }
    if (i > 300) throw new Error('server did not start'); // 60 s: slow when the simulator tests run in parallel
    await new Promise((r) => setTimeout(r, 200));
  }
  const d = loadDrills('ccna')[0];
  const post = (id: string, body: unknown) => fetch(`${base}/buildit/drill/${id}/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  const list = await (await fetch(`${base}/buildit?track=ccna&module=${d.module}`)).json();
  assert.ok(list.drills.some((x: any) => x.id === d.id && x.mode === 'hints' && x.mastered === false));
  assert.deepEqual((await (await fetch(`${base}/buildit?module=nope`)).json()).drills, []);

  const view = await (await fetch(`${base}/buildit/drill/${d.id}?track=ccna`)).json();
  assert.equal(view.mode, 'hints');
  assert.ok(view.hints.length && view.solution === undefined && view.require === undefined);
  assert.equal((await fetch(`${base}/buildit/drill/nope`)).status, 404);

  assert.equal((await post('nope', { config: 'x' })).status, 404);
  assert.equal((await post(d.id, {})).status, 400);
  assert.equal((await post(d.id, { config: 5 })).status, 400);
  assert.equal((await post(d.id, { config: 'x'.repeat(20001) })).status, 400);
  assert.equal((await post(d.id, { config: '', seconds: -1 })).status, 400);
  assert.equal((await post(d.id, { config: '', seconds: '10' })).status, 400);
  assert.equal((await post(d.id, { config: '', seconds: 36001 })).status, 400);

  const bad = await (await post(d.id, { config: '', mode: 'bogus' })).json();
  assert.equal(bad.correct, false);
  assert.equal(bad.mode, 'hints'); // unknown mode falls back to the drill's current mode
  assert.equal(bad.next.mode, 'hints');
  const good = await (await post(d.id, { config: d.solution, seconds: 30.4 })).json();
  assert.equal(good.correct, true);
  assert.equal(good.seconds, 30);
  assert.equal(good.solution, d.solution);
  assert.equal(good.next.mode, 'recall');
});

test('block headers can be abbreviated; names must be typed in full; order is checked when asked', async () => {
  const { checkDrill: check, parseConfig: parse, lineMatch: lm } = await import('./practice/buildit.js');
  assert.deepEqual(parse('lin vty 0 4\n login local\nip acc ext WEB\n permit tcp any any eq 80\nin g0/1\n no shut').blocks.map((b) => b.header), ['lin vty 0 4', 'ip acc ext WEB', 'in g0/1']);
  assert.ok(!lm('name USERS', 'name us'));
  assert.ok(lm('name USERS', 'name users'));
  const d = { id: 't', module: 'm', title: 't', spec: 's', hints: ['x'], solution: '', ordered: true,
    require: [{ line: 'deny ip any host 10.0.0.1', under: 'ip access-list extended A' }, { line: 'permit ip any any', under: 'ip access-list extended A' }] };
  assert.ok(check(d, 'ip access-list extended A\n deny ip any host 10.0.0.1\n permit ip any any').correct);
  assert.ok(!check(d, 'ip access-list extended A\n permit ip any any\n deny ip any host 10.0.0.1').correct);
});
