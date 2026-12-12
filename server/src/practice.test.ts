import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.LABPANE_DATA = mkdtempSync(path.join(tmpdir(), 'labpane-practice-'));
const { loadCourse } = await import('./practice/course.js');
const { generators, generate } = await import('./practice/generators.js');
const { checkAnswer } = await import('./practice/check.js');
const engine = await import('./practice/engine.js');

test('the CCNA course loads, validates and has 12 chapters', () => {
  const c = loadCourse('ccna')!;
  assert.equal(c.chapters.length, 12);
  const modules = c.chapters.flatMap((ch) => ch.modules);
  assert.ok(modules.length >= 35, `modules: ${modules.length}`);
  const items = modules.flatMap((m) => m.items);
  assert.ok(items.length >= 200, `items: ${items.length}`);
  // Shuffling must spread right answers, and lab checks must be valid regexes.
  const positions = new Set(items.filter((i) => i.type === 'mcq').map((i) => i.answer));
  assert.ok(positions.size >= 4);
  for (const it of items.filter((i) => i.type === 'lab')) for (const ck of it.checks!) new RegExp(ck.expect, 'm');
});

test('every generator is deterministic and accepts its own answer', () => {
  for (const type of Object.keys(generators)) {
    for (let seed = 1; seed <= 300; seed++) {
      const a = generate(type, seed);
      assert.deepEqual(generate(type, seed), a, `${type} seed ${seed} not deterministic`);
      assert.ok(a.prompt, `${type} has prompt`);
      if (a.type === 'mcq') {
        assert.ok(a.options!.length >= 2 && new Set(a.options).size === a.options!.length, `${type}:${seed} options ${a.options}`);
        assert.equal(checkAnswer(a, a.answer as number)!.correct, true);
        assert.equal(checkAnswer(a, ((a.answer as number) + 1) % a.options!.length)!.correct, false);
      } else if (a.type === 'short') {
        const ans = Array.isArray(a.answer) ? a.answer[0] : String(a.answer);
        assert.equal(checkAnswer(a, String(ans))!.correct, true, `${type}:${seed} own answer ${ans}`);
      }
    }
  }
});

test('engine: unseen items first, a miss comes back after 3 others, progress counts', () => {
  const m = loadCourse('ccna')!.chapters[0].modules[0];
  const first = engine.nextItem('ccna', m, 1)!;
  assert.equal(first.id, m.items[0].id);
  engine.recordAttempt('ccna', m.id, first.id, 'x', false);
  const seen = [first.id];
  for (let i = 0; i < 3; i++) {
    const it = engine.nextItem('ccna', m, 10 + i)!;
    assert.ok(!seen.includes(it.id));
    seen.push(it.id);
    engine.recordAttempt('ccna', m.id, it.id, 'ok', true);
  }
  assert.equal(engine.nextItem('ccna', m, 99)!.id, first.id, 'the miss is retried');
  const s = engine.moduleStats(m);
  assert.equal(s.attempts, 4);
  assert.equal(s.done, 3);
  assert.equal(s.mastered, false);
});

test('engine: tutor-written items join the module and can be rebuilt by id', () => {
  const m = loadCourse('ccna')!.chapters[0].modules.find((x) => x.id === 'ch01-virtualization')!;
  const it = engine.addCustomItem('ccna', m.id, { type: 'short', kind: 'text', prompt: 'Name a type 2 hypervisor', answer: ['virtualbox'] });
  assert.equal(it.id, `${m.id}/tutor-1`);
  assert.equal(engine.itemById('ccna', m.id, it.id)!.prompt, 'Name a type 2 hypervisor');
  assert.ok(engine.allItems(m).some((x) => x.id === it.id));
});

test('public items never carry answers, rubrics or regexes', () => {
  for (const m of loadCourse('ccna')!.chapters.flatMap((c) => c.modules))
    for (const it of m.items) {
      const p = JSON.stringify(engine.publicItem(it));
      assert.ok(!p.includes('"answer"') && !p.includes('"rubric"') && !p.includes('"expect"') && !p.includes('"explain"'));
    }
});

test('lab generators make valid tasks with checks for real lab nodes', () => {
  const nodes = ['R1', 'R2', 'R3', 'PC1', 'SRV1'];
  for (const type of Object.keys(generators).filter((t) => t.startsWith('lab-'))) {
    for (let seed = 1; seed <= 100; seed++) {
      const it = generate(type, seed);
      assert.equal(it.type, 'lab');
      assert.equal(it.lab, 'ccna-routing');
      assert.ok(it.checks!.length >= 1);
      for (const c of it.checks!) {
        new RegExp(c.expect, 'm');
        assert.ok(nodes.includes(c.node), `${type} node ${c.node}`);
        assert.match(c.command, /^(show [a-z0-9 ._:/-]+|ping [0-9.]+)$/, `${type} command ${c.command}`);
      }
    }
  }
});

test('every module with generators has drills, and every generator in the course exists', () => {
  for (const m of loadCourse('ccna')!.chapters.flatMap((c) => c.modules))
    for (const g of m.generators) assert.ok(generators[g.type], `${m.id}: unknown generator ${g.type}`);
});

test('ladder: a module starts at its lowest level and moves up once that level is passed', () => {
  const m = loadCourse('ccna')!.chapters.flatMap((c) => c.modules).find((x) => x.id === 'ch08-fhrp')!;
  const s0 = engine.moduleStats(m);
  assert.equal(s0.level, 1);
  // Answer level-1 items right until the level passes.
  for (let i = 0; i < 30 && engine.moduleStats(m).level === 1; i++) {
    const it = engine.nextItem('ccna', m, 5000 + i * 7)!;
    engine.recordAttempt('ccna', m.id, it.id, 'ok', true);
  }
  const s1 = engine.moduleStats(m);
  assert.ok(s1.levels[0].passed, 'level 1 passed');
  assert.ok(s1.level > 1, `moved up to ${s1.level}`);
  // Mostly current-level work from now on.
  const { levelOf } = { levelOf: (id: string) => engine.publicItem(engine.itemById('ccna', m.id, id)!).level };
  let atCur = 0;
  for (let i = 0; i < 20; i++) {
    const it = engine.nextItem('ccna', m, 9000 + i * 1013)!;
    if (levelOf(it.id) === s1.level) atCur++;
    engine.recordAttempt('ccna', m.id, it.id, 'ok', true);
  }
  assert.ok(atCur >= 10, `current-level items: ${atCur}/20`);
});

test('typed IOS commands accept abbreviations and interface variants', () => {
  const item = (answer: string) => ({ id: 'x', type: 'short', prompt: '', answer: [answer] }) as never;
  const ok = (a: string, g: string) => checkAnswer(item(a), g)!.correct;
  assert.ok(ok('show ip interface brief', 'sh ip int br'));
  assert.ok(ok('switchport voice vlan 150', 'sw voice vlan 150'));
  assert.ok(ok('interface g0/1', 'int GigabitEthernet0/1'));
  assert.ok(ok('show ip nat statistics', 'show ip nat stat'));
  assert.ok(!ok('switchport voice vlan 150', 'sw voice vlan 151'));
  assert.ok(!ok('interface fa0/1', 'int gi0/1'));
  assert.ok(!ok('store-and-forward', 'store'));
});

test('mock exam: blueprint weights, no answers in the view, scoring per domain', async () => {
  const exam = await import('./practice/exam.js');
  const e = exam.startExam('ccna', 100);
  assert.equal(e.items.length, 100);
  const by = (d: string) => e.items.filter((i) => i.domain === d).length;
  assert.deepEqual(['1', '2', '3', '4', '5'].map(by), [25, 25, 20, 20, 10]);
  assert.equal(new Set(e.items.map((i) => i.id)).size, 100);
  assert.ok(e.items.every((i: any) => i.answer === undefined && i.explain === undefined));
  const res = exam.submitExam(e.id, { [e.items[0].id]: 0 });
  assert.equal(res.total, 100);
  assert.equal(res.domains.reduce((a: number, d: any) => a + d.total, 0), 100);
  assert.ok(res.review.every((r: any) => r.expected !== undefined));
  assert.equal(exam.listExams('ccna')[0].id, e.id);
});

test('grader: prefix items with a full prefix answer are not matched by junk; abbreviated stored commands accept the full word', () => {
  const item = (answer: string[], kind?: string) => ({ id: 'x', type: 'short', kind, prompt: '', answer }) as never;
  assert.ok(!checkAnswer(item(['172.16.0.0/22'], 'prefix'), 'hello')!.correct);
  assert.ok(checkAnswer(item(['172.16.0.0/22'], 'prefix'), '172.16.0.0/22')!.correct);
  assert.ok(checkAnswer(item(['/23'], 'prefix'), '23')!.correct);
  assert.ok(!checkAnswer(item(['/23'], 'prefix'), 'abc')!.correct);
  assert.ok(checkAnswer(item(['debug ip ospf adj']), 'debug ip ospf adjacency')!.correct);
  assert.ok(!checkAnswer(item(['fe80::202:b3ff:fe1e:8329'], 'text'), 'fe80:0000:0000:0000:0202:b3ff:fe1e:8329')!.correct);
});

test('flashcards: every non-capstone module has a deck, new cards are capped per day, grading schedules', async () => {
  const fc = await import('./practice/flashcards.js');
  const course = loadCourse('ccna')!;
  const cards = fc.allCards('ccna');
  const mods = course.chapters.flatMap((c) => c.modules).filter((m) => !m.id.startsWith('ch12'));
  for (const m of mods) assert.ok(cards.filter((c) => c.module === m.id).length >= 8, `${m.id} has a deck`);
  assert.equal(new Set(cards.map((c) => c.id)).size, cards.length, 'card ids are unique');
  const q = fc.studyQueue('ccna');
  assert.equal(q.due.length, 0);
  assert.equal(q.new.length, fc.NEW_PER_DAY);
  const first = q.new[0];
  const r = fc.gradeCard('ccna', first.id, 'good')!;
  assert.ok(new Date(r.due) > new Date());
  const again = fc.gradeCard('ccna', q.new[1].id, 'again')!;
  assert.ok(again.intervalDays < 1, 'a missed card comes back the same day');
  const q2 = fc.studyQueue('ccna');
  assert.equal(q2.new.length, fc.NEW_PER_DAY - 2, 'introduced cards count against the daily limit');
  assert.equal(q2.stats.reviewedToday, 2);
  assert.equal(fc.studyQueue('ccna', { module: 'ch01-cli' }).new.length >= 8 || first.module !== 'ch01-cli', true);
  assert.deepEqual(Object.keys(fc.previewIntervals('ccna', first.id)), ['again', 'hard', 'good', 'easy']);
  assert.equal(fc.parseDeck('# c\nA :: B\nbad line\nC :: D\\nE', 'm').length, 2);
});
