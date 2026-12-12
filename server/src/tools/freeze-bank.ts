// Freeze checked generator output into a module's fixed question bank (content/<track>/bank/<module>.yaml).
// Usage: npx tsx src/tools/freeze-bank.ts [--total 100] [--force] [module ...]
// Every item is validated before it is kept: unique prompt, a well-formed answer, and the grader accepts the stored answer.
// Existing bank files are kept (so item ids stay stable) unless --force.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse, stringify } from 'yaml';
import { generate } from '../practice/generators.js';
import { checkAnswer } from '../practice/check.js';
import { GEN_LEVEL } from '../practice/levels.js';
import type { PracticeItem } from '../practice/types.js';

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(n);
const opt = (n: string, d: number) => (args.includes(n) ? Number(args[args.indexOf(n) + 1]) : d);
const TOTAL = opt('--total', 100);
const CAP = opt('--cap', 35); // no single generator may fill more than this many slots in one module
const force = flag('--force');
const only = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--total' && args[i - 1] !== '--cap');
const track = 'ccna';
const root = path.resolve('content', track);

const norm = (s: string) => s.toLowerCase().replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim();

export function valid(it: PracticeItem): string | null {
  if (!it.prompt?.trim()) return 'no prompt';
  if (it.type === 'mcq') {
    const o = it.options ?? [];
    if (o.length < 3 || new Set(o.map(norm)).size !== o.length) return 'mcq options';
    if (typeof it.answer !== 'number' || !o[it.answer]) return 'mcq answer';
  } else if (it.type === 'short') {
    const a = Array.isArray(it.answer) ? it.answer : [it.answer];
    if (!a.length || a.some((x) => x === undefined || String(x).trim() === '' || /NaN|undefined/.test(String(x)))) return 'short answer';
    if (!checkAnswer(it, String(a[0]))?.correct) return 'grader rejects its own answer';
  } else if (it.type === 'lab') {
    if (!it.checks?.length) return 'lab checks';
  } else if (it.type === 'free') {
    if (!it.rubric) return 'free rubric';
  }
  if (/undefined|NaN|\[object/.test(JSON.stringify(it))) return 'template leak';
  return null;
}

interface ModuleYaml { id: string; items?: { prompt: string }[]; generators?: (string | { type: string; weight?: number })[]; optional?: boolean }

function modules(): ModuleYaml[] {
  const dir = path.join(root, 'course');
  const files = readdirSync(dir).filter((f: string) => f.endsWith('.yaml')).sort();
  return files.flatMap((f: string) => (parse(readFileSync(path.join(dir, f), 'utf8')).modules ?? []) as ModuleYaml[]);
}

const report: string[] = [];
mkdirSync(path.join(root, 'bank'), { recursive: true });
for (const m of modules()) {
  if (only.length && !only.includes(m.id)) continue;
  const gens = (m.generators ?? []).map((g) => (typeof g === 'string' ? { type: g, weight: 1 } : { weight: 1, ...g }));
  const file = path.join(root, 'bank', `${m.id}.yaml`);
  if (!gens.length) { report.push(`${m.id}: no generators`); continue; }
  if (existsSync(file) && !force) { report.push(`${m.id}: bank exists, kept`); continue; }
  const hand = m.items?.length ?? 0;
  const want = Math.max(0, TOTAL - hand);
  const seen = new Set((m.items ?? []).map((i) => norm(i.prompt)));
  const pools = gens.map((g) => ({ ...g, cap: (g as { cap?: number }).cap ?? CAP, seed: 1, kept: 0, dry: 0, rejected: 0 }));
  const out: (PracticeItem & { source: string })[] = [];
  const reasons: Record<string, number> = {};
  // Round-robin by weight; a generator that keeps repeating itself is "dry" and dropped.
  while (out.length < want && pools.some((p) => p.dry < 400 && p.kept < p.cap)) {
    for (const p of pools) {
      if (out.length >= want || p.dry >= 400 || p.kept >= p.cap) continue;
      for (let w = 0; w < (p.weight ?? 1) && out.length < want; w++) {
        let got = false;
        while (!got && p.dry < 400) {
          const it = generate(p.type, p.seed++ * 7919 + 13);
          const key = norm(it.prompt);
          const bad = valid(it);
          if (bad) { reasons[`${p.type}: ${bad}`] = (reasons[`${p.type}: ${bad}`] ?? 0) + 1; p.rejected++; p.dry++; continue; }
          if (seen.has(key)) { p.dry++; continue; }
          seen.add(key);
          const { id: _id, ...rest } = it;
          out.push({ ...rest, id: `bank${out.length + 1}`, level: it.level ?? GEN_LEVEL[p.type] ?? 2, source: p.type });
          p.kept++; p.dry = 0; got = true;
        }
      }
    }
  }
  writeFileSync(file, stringify(out, { lineWidth: 0 }));
  report.push(`${m.id}: hand ${hand} + bank ${out.length} = ${hand + out.length} (${pools.map((p) => `${p.type} ${p.kept}${p.rejected ? `, ${p.rejected} rejected` : ''}`).join('; ')})${Object.keys(reasons).length ? ` REJECTS ${JSON.stringify(reasons)}` : ''}`);
}
console.log(report.join('\n'));
