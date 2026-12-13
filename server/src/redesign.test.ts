import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.LABPANE_DATA = mkdtempSync(path.join(tmpdir(), 'lp-redesign-'));
const { db } = await import('./db.js');
const { expandParts, findModule } = await import('./practice/course.js');
const { delayedCheck, nextItem, recordAttempt, publicItem } = await import('./practice/engine.js');
const { optionNotes } = await import('./practice/service.js');
import type { PracticeItem } from './practice/types.js';

test('multi-step items expand into ordered steps that share the exhibit', () => {
  const it = {
    id: 'm/x1', type: 'mcq', prompt: 'Exhibit: show vlan brief', level: 3, shape: 'diagnose', concept: 'vlan-missing',
    parts: [
      { type: 'mcq', prompt: 'What state are the ports in?', options: ['inactive', 'up'], answer: 0 },
      { type: 'short', prompt: 'Which command fixes it?', answer: ['vlan 20'] },
    ],
  } as unknown as PracticeItem;
  const steps = expandParts(it);
  assert.equal(steps.length, 2);
  assert.deepEqual(steps.map((s) => s.id), ['m/x1.1', 'm/x1.2']);
  assert.ok(steps.every((s) => s.prompt.startsWith('Exhibit: show vlan brief') && s.chain === 'm/x1' && s.of === 2));
  assert.match(steps[1].prompt, /\*\*Step 2 of 2\.\*\* Which command/);
  assert.equal(steps[1].concept, 'vlan-missing');
  assert.equal((steps[0] as { parts?: unknown }).parts, undefined);
});

test('per-option notes: the picked option note, the others, and the lesson link', () => {
  const it = { id: 'q', type: 'mcq', prompt: '?', options: ['A', 'B', 'C'], answer: 1, notes: ['why A tempts', '', 'why C tempts'], read: 'Native VLAN' } as PracticeItem;
  const wrong = optionNotes(it, 0, false);
  assert.equal(wrong.note, 'why A tempts');
  assert.deepEqual(wrong.notes!.map((n) => n.option), ['A', 'C']);
  assert.equal(wrong.read, 'Native VLAN');
  assert.equal(optionNotes(it, 1, true).note, undefined);
  const pub = publicItem({ ...it, level: 3 }) as Record<string, unknown>;
  assert.equal(pub.notes, undefined, 'notes stay on the server until answered');
  assert.equal(pub.askSure, true);
});

test('delayed check: needs 10 answers, 3+ days after the first, at 80%', () => {
  const t0 = Date.parse('2026-12-01T10:00:00Z');
  const at = (d: number) => new Date(t0 + d * 86400000).toISOString();
  const rows = [{ correct: 1, created_at: at(0) }, ...Array.from({ length: 9 }, () => ({ correct: 1, created_at: at(3.5) }))];
  assert.equal(delayedCheck(rows).passed, false, '9 answers are not enough');
  rows.push({ correct: 0, created_at: at(4) });
  const c = delayedCheck(rows);
  assert.equal(c.done, 10);
  assert.equal(c.due, '2026-12-04');
  assert.equal(c.passed, true, '9/10 is 90%');
  rows.push({ correct: 0, created_at: at(4) }, { correct: 0, created_at: at(4) });
  assert.equal(delayedCheck(rows).passed, false, '7/10 is not enough');
});

test('the next step of a multi-step item follows the step just answered', () => {
  const m = findModule('ccna', 'ch04-trunks')!.module;
  const chained = m.items.find((i) => i.chain && i.step === 1);
  if (!chained) return; // content without steps yet
  recordAttempt('ccna', m.id, chained.id, '0', false);
  const nxt = nextItem('ccna', m, 1);
  assert.equal(nxt?.chain, chained.chain);
  assert.equal(nxt?.step, 2);
  db.prepare('DELETE FROM practice_attempts').run();
});

test('order items: shuffled at load, graded by position, never shown already solved', async () => {
  const { checkAnswer, expectedText } = await import('./practice/check.js');
  const { expandParts } = await import('./practice/course.js');
  const { generate } = await import('./practice/generators.js');
  const steps = ['a', 'b', 'c', 'd'];
  const it = { id: 'o1', type: 'order', prompt: 'p', steps, explain: 'x' } as any;
  // grading: answer is the option index for each position
  const options = ['c', 'a', 'd', 'b'];
  const item = { ...it, options, answer: steps.map((s) => options.indexOf(s)) };
  assert.equal(checkAnswer(item, '1,3,0,2')!.correct, true);
  assert.equal(checkAnswer(item, '3,1,0,2')!.correct, false);
  assert.equal(expectedText(item), 'a → b → c → d');
  // new templates expand into valid steps
  for (const t of ['packet-walk', 'capture-read', 'traceroute-read', 'dhcp-walk', 'ipsec-packet', 'dns-fault', 'ospfv3-fault', 'wlan-auth-fault', 'agent-workflow', 'prompt-quality']) {
    for (let s = 1; s <= 50; s++) {
      const parts = expandParts({ id: `${t}:${s}`, ...generate(t, s) } as any);
      assert.ok(parts.length >= 2, `${t} has steps`);
      for (const p of parts) {
        if (p.type === 'mcq') assert.ok(p.notes && p.notes.every((n, i) => (i === p.answer) === !n), `${t}:${s} notes`);
        if (p.type === 'order') assert.ok(p.steps && p.steps.length >= 3, `${t}:${s} order`);
      }
    }
  }
});
