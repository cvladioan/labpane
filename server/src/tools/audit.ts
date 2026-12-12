// Content audit: every item of every module (hand-written + fixed bank), plus flashcards and readings.
// Usage: npx tsx src/tools/audit.ts [--verbose]
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { loadCourse } from '../practice/course.js';
import { checkAnswer } from '../practice/check.js';
import type { PracticeItem } from '../practice/types.js';

const verbose = process.argv.includes('--verbose');
const course = loadCourse('ccna');
if (!course) throw new Error('no course');
const root = path.resolve('content', 'ccna');
const norm = (s: string) => s.toLowerCase().replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim();
const grams = (s: string) => { const t = norm(s); const g = new Set<string>(); for (let i = 0; i < t.length - 2; i++) g.add(t.slice(i, i + 3)); return g; };
const jac = (a: Set<string>, b: Set<string>) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n || 1); };

const issues: string[] = [];
const add = (m: string, id: string, what: string) => issues.push(`${m}/${id}: ${what}`);
let total = 0;
const rows: string[] = [];
for (const ch of course.chapters) for (const m of ch.modules) {
  const items = m.items as (PracticeItem & { level?: number; explain?: string })[];
  total += items.length;
  const lv = [0, 0, 0, 0, 0];
  const types: Record<string, number> = {};
  for (const it of items) {
    lv[it.level ?? 0]++;
    types[it.type] = (types[it.type] ?? 0) + 1;
    if (!it.level) add(m.id, it.id, 'no level');
    if (/\btodo\b|lorem|\?\?\?/i.test(JSON.stringify(it)) || /undefined|NaN/.test(JSON.stringify(it))) add(m.id, it.id, 'placeholder text');
    if (it.type === 'mcq') {
      const o = it.options ?? [];
      if (new Set(o.map(norm)).size !== o.length) add(m.id, it.id, 'duplicate options');
      if (o.length < 3) add(m.id, it.id, 'fewer than 3 options');
      const right = o[it.answer as number] ?? '';
      const longest = Math.max(...o.filter((_, i) => i !== it.answer).map((x) => x.length));
      if (o.length <= 4 && right.length > 21 && right.length > 1.5 * longest) add(m.id, it.id, `right answer much longer than distractors (${right.length} vs ${longest})`);
      if (o.some((x) => /all of the above|none of the above/i.test(x))) add(m.id, it.id, 'all/none of the above');
      if (!it.explain) add(m.id, it.id, 'mcq without explanation');
    } else if (it.type === 'short') {
      const ans = (Array.isArray(it.answer) ? it.answer : [it.answer]).map(String);
      for (const a of ans) if (!checkAnswer(it, a)?.correct) add(m.id, it.id, `grader rejects its own answer "${a}"`);
      if (!it.explain) add(m.id, it.id, 'short without explanation');
    } else if (it.type === 'lab') {
      for (const c of it.checks ?? []) { try { new RegExp(c.expect); } catch { add(m.id, it.id, `bad regex ${c.expect}`); } }
      if (!it.checks?.length) add(m.id, it.id, 'lab without checks');
    } else if (it.type === 'free') {
      if (!it.rubric || it.rubric.length < 30) add(m.id, it.id, 'thin rubric');
    }
  }
  // near duplicates inside the module
  const g = items.map((i) => grams(i.prompt));
  for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) {
    if (items[a].prompt.length > 160 && items[b].prompt.length > 160) continue; // long scenario prompts share boilerplate
    const sa = (items[a] as { source?: string }).source, sb = (items[b] as { source?: string }).source;
    if (sa && sa === sb && norm(items[a].prompt) !== norm(items[b].prompt)) continue; // same template, different values
    const s = jac(g[a], g[b]);
    if (s > 0.88) add(m.id, `${items[a].id}~${items[b].id}`, `near-duplicate prompts (${s.toFixed(2)})`);
  }
  if (!existsSync(path.join(root, 'reading', `${m.id}.md`))) add(m.id, '-', 'no reading');
  if (!existsSync(path.join(root, 'flashcards', `${m.id}.txt`))) add(m.id, '-', 'no flashcards');
  rows.push(`${m.id.padEnd(22)} ${String(items.length).padStart(4)}  L1-4 ${lv.slice(1).join('/')}  ${Object.entries(types).map(([k, v]) => `${k} ${v}`).join(', ')}${m.optional ? '  (optional)' : ''}`);
}
for (const f of readdirSync(path.join(root, 'flashcards'))) {
  readFileSync(path.join(root, 'flashcards', f), 'utf8').split('\n').forEach((l, i) => {
    if (l.trim() && !l.startsWith('#') && !/^.+ :: .+$/.test(l)) issues.push(`flashcards/${f}:${i + 1}: bad line`);
  });
}
console.log(rows.join('\n'));
console.log(`\n${total} items in ${rows.length} modules; ${issues.length} issues`);
const byKind: Record<string, number> = {};
for (const s of issues) { const k = s.replace(/^[^:]+: /, '').replace(/\(.*\)|".*"/g, '').trim(); byKind[k] = (byKind[k] ?? 0) + 1; }
console.log(byKind);
if (verbose) console.log(issues.join('\n'));
