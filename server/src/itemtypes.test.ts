import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCourse } from './practice/course.js';
import { checkAnswer, answerText } from './practice/check.js';
import { publicItem } from './practice/engine.js';

const all = () => loadCourse('ccna')!.chapters.flatMap((c) => c.modules).flatMap((m) => m.items);

test('choose-two and matching items: shuffled, graded, answers hidden', () => {
  const multi = all().filter((i) => i.type === 'multi');
  const match = all().filter((i) => i.type === 'match');
  assert.ok(multi.length >= 20 && match.length >= 20, `${multi.length} multi, ${match.length} match`);
  for (const it of multi) {
    const right = (it.answer as number[]).join(',');
    assert.equal(checkAnswer(it, right)!.correct, true, it.id);
    assert.equal(checkAnswer(it, [...(it.answer as number[])].reverse().join(','))!.correct, true, 'order does not matter');
    assert.equal(checkAnswer(it, String((it.answer as number[])[0]))!.correct, false, 'one of two is wrong');
    assert.match(it.prompt, /Choose (two|three)/);
  }
  for (const it of match) {
    const a = it.answer as number[];
    assert.equal(new Set(a).size, a.length);
    assert.equal(checkAnswer(it, a.join(','))!.correct, true, it.id);
    const swapped = [a[1], a[0], ...a.slice(2)];
    assert.equal(checkAnswer(it, swapped.join(','))!.correct, false);
    assert.ok(answerText(it, a.join(',')).includes(' → '));
    const pub = publicItem(it) as any;
    assert.equal(pub.answer, undefined);
    assert.equal(pub.pairs, undefined);
    assert.equal(pub.lefts.length, a.length);
  }
});
