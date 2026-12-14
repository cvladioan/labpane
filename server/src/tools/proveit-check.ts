// Checks the Prove it items: npx tsx src/tools/proveit-check.ts [module ...]
// Loads the course (which validates every item), then per module: counts, ids, shapes, that every auto-graded
// item accepts its own answer, and that no item is a near copy of a practice item (Prove it must be unseen).
import { loadCourse } from '../practice/course.js';
import { checkAnswer } from '../practice/check.js';
import type { PracticeItem } from '../practice/types.js';

const want = new Set(process.argv.slice(2));
const course = loadCourse('ccna')!;
const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9./:]+/g, ' ').split(' ').filter((w) => w.length > 2));
const jaccard = (a: Set<string>, b: Set<string>) => {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / (a.size + b.size - n || 1);
};
const modelAnswer = (it: PracticeItem) => (it.type === 'short' ? (it.answer as string[])[0] : Array.isArray(it.answer) ? (it.answer as number[]).join(',') : (it.answer as number));
let bad = 0;
let total = 0;
for (const ch of course.chapters)
  for (const m of ch.modules) {
    if (want.size && !want.has(m.id)) continue;
    if (m.optional) continue;
    const pv = m.proveit ?? [];
    const errs: string[] = [];
    const auto = pv.filter((it) => it.type !== 'free');
    const free = pv.filter((it) => it.type === 'free');
    if (!pv.length) {
      errs.push('no proveit file');
    } else {
      if (auto.length < 9) errs.push(`only ${auto.length} auto-graded items (want 9+)`);
      if (free.length < 3) errs.push(`only ${free.length} explain items (want 3+)`);
      const mcqs = auto.filter((it) => it.type === 'mcq').length;
      if (mcqs > Math.ceil(auto.length * 0.6)) errs.push(`${mcqs}/${auto.length} auto items are mcq (max 60%)`);
      const shapes = new Set(pv.map((it) => it.shape).filter(Boolean));
      if (shapes.size < 4) errs.push(`only ${shapes.size} shapes`);
      for (const it of pv) {
        const local = it.id.slice(m.id.length + 1).replace(/^prove-/, '');
        if (!/^p\d+$/.test(local)) errs.push(`${local}: ids must be p1, p2, ...`);
        if (!it.shape) errs.push(`${local}: no shape`);
        if ((it.level ?? 0) < 2) errs.push(`${local}: level must be 2-4`);
        if (it.type === 'mcq' && typeof it.answer === 'number') {
          const L = it.options!.map((o) => o.length);
          if (L.every((x, k) => k === it.answer || L[it.answer as number] > x * 1.3)) errs.push(`${local}: the right option is clearly the longest (a give-away)`);
        }
        if (it.type !== 'free') {
          if (!it.explain) errs.push(`${local}: no explain`);
          const r = checkAnswer(it, modelAnswer(it));
          if (!r?.correct) errs.push(`${local}: does not accept its own answer`);
        }
        const w = words(it.prompt);
        for (const b of m.items) {
          const j = jaccard(w, words(b.prompt));
          if (j > 0.6) errs.push(`${local}: too close to practice item ${b.id.slice(m.id.length + 1)} (${j.toFixed(2)})`);
        }
      }
    }
    total += pv.length;
    if (errs.length) {
      bad++;
      console.log(`✗ ${m.id}\n  - ${errs.join('\n  - ')}`);
    } else console.log(`✓ ${m.id}: ${auto.length} auto + ${free.length} explain`);
  }
console.log(`${total} Prove it items; ${bad} module(s) with problems`);
process.exit(bad ? 1 : 0);
