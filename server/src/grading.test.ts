import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.LABPANE_DATA = mkdtempSync(path.join(tmpdir(), 'labpane-grade-'));
const store = await import('./db.js');
const { tutorTools } = await import('./tutor.js');

const call = async (tools: any[], name: string, args: any) => {
  const t = tools.find((x) => x.name === name);
  const r = await t.handler(args, undefined);
  return r.content[0].text as string;
};

test('only the first grade per concept per question counts, and unknown concepts are created', async () => {
  store.createSession('s1', 'test', 'ccna');
  const tools = tutorTools('s1', 'ccna', () => {});
  await call(tools, 'ask_question', { prompt: 'Is the frame tagged on Fa0/1?', kind: 'free', tests: ['dot1q'] });
  const first = await call(tools, 'grade_recall', { grades: [{ conceptId: 'dot1q', grade: 'again', name: '802.1Q tagging' }] });
  assert.match(first, /802\.1Q tagging: again/);
  const second = await call(tools, 'grade_recall', { grades: [{ conceptId: 'dot1q', grade: 'good' }] });
  assert.match(second, /already graded/);
  const c = store.getConcept('dot1q')!;
  assert.equal(c.attempts, 1);
  assert.equal(c.correct, 0);
  assert.equal(c.status, 'shaky');
});

test('a hinted answer is capped at hard', async () => {
  store.createSession('s2', 'test', 'ccna');
  const tools = tutorTools('s2', 'ccna', () => {});
  await call(tools, 'ask_question', { prompt: 'Which port floods?', kind: 'free', hints: ['a', 'b'] });
  const p = store.getPane('s2');
  p.question!.hintsOpened = 2;
  store.savePane('s2', p);
  const out = await call(tools, 'grade_recall', { grades: [{ conceptId: 'flooding', grade: 'good' }] });
  assert.match(out, /flooding: hard \(capped: 2 hint/);
});
