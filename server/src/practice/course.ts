// Course structure (chapters > modules) loaded from content/<track>/course/*.yaml.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import type { PracticeItem } from './types.js';
import { generators } from './generators.js';
import { rng } from './rng.js';
import { builtinTopologies } from '../topologies.js';
import { CLUSTER_LAB, labTaskId } from '../k8s/tasks.js';

/** Content files put the right option first; shuffle per item (stable, seeded by its id). */
function shuffleMcq(it: PracticeItem): PracticeItem {
  // Per-option notes travel with their option through the shuffle.
  const withNotes = (opts: string[], options: string[]) =>
    it.notes ? { notes: options.map((o) => it.notes![opts.indexOf(o)] ?? '') } : {};
  let h = 2166136261;
  for (const c of it.id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  // "Choose two": answer lists the right options' indexes in the content order.
  if (it.type === 'multi' && it.options && Array.isArray(it.answer)) {
    const right = (it.answer as number[]).map((i) => it.options![i]);
    const options = rng(h).shuffle([...it.options]);
    return { ...it, options, ...withNotes(it.options, options), answer: right.map((o) => options.indexOf(o)).sort((a, b) => a - b) };
  }
  // Matching: pairs left -> right; the right column is shuffled, answer = its index for each left.
  if (it.type === 'match' && it.pairs) {
    const options = rng(h).shuffle(it.pairs.map((p) => p[1]));
    return { ...it, lefts: it.pairs.map((p) => p[0]), options, answer: it.pairs.map((p) => options.indexOf(p[1])) };
  }
  // Ordering: steps are written in the right order; shown shuffled, answer = option index for each position.
  if (it.type === 'order' && it.steps) {
    let options = rng(h).shuffle([...it.steps]);
    if (options.every((o, i) => o === it.steps![i])) options = [...options.slice(1), options[0]];
    return { ...it, options, answer: it.steps.map((s) => options.indexOf(s)) };
  }
  if (it.type !== 'mcq' || !it.options || typeof it.answer !== 'number') return it;
  const right = it.options[it.answer];
  const options = rng(h).shuffle([...it.options]);
  return { ...it, options, ...withNotes(it.options, options), answer: options.indexOf(right) };
}

export interface ModuleDef {
  id: string;
  title: string;
  summary?: string;
  objectives: string[];
  exam?: string[]; // exam topic refs, e.g. ["1.3"]
  lesson?: number; // lesson script step to teach from
  topology?: string; // built-in topology to show
  lab?: string; // lab template for hands-on items
  target: number; // practice items to complete
  optional?: boolean; // outside the current exam (v1.1-only extras)
  reading?: string; // short lesson (markdown) the learner reads before practicing
  generators: { type: string; weight?: number }[];
  bankFrom?: { type: string; weight?: number }[]; // generators the fixed bank was frozen from
  items: PracticeItem[];
  proveit?: PracticeItem[]; // held-out items for the module's Prove it check, never used in practice
}
export interface ChapterDef {
  id: string;
  title: string;
  summary?: string;
  modules: ModuleDef[];
}
export interface Course {
  track: string;
  title: string;
  chapters: ChapterDef[];
}

/** A multi-step item ("parts" on one exhibit) becomes one item per step: <id>.1, <id>.2 ... served in order. */
export function expandParts(it: PracticeItem): PracticeItem[] {
  if (!it.parts?.length) return [it];
  // Answer fields belong to each step; only the shared context is inherited.
  const { parts, options: _o, notes: _n, answer: _a, kind: _k, explain: _e, ...base } = it;
  const of = parts.length;
  return parts.map((p, k) => ({
    ...base,
    ...p,
    id: `${it.id}.${k + 1}`,
    prompt: `${it.prompt.trim()}\n\n**Step ${k + 1} of ${of}.** ${String(p.prompt ?? '').trim()}`,
    level: p.level ?? it.level,
    shape: p.shape ?? it.shape,
    concept: p.concept ?? it.concept,
    read: p.read ?? it.read,
    chain: it.id,
    step: k + 1,
    of,
  })) as PracticeItem[];
}

const contentDir = () => process.env.LABPANE_CONTENT ?? path.resolve('content');
const cache = new Map<string, Course>();

/** Fixed question bank for a module (content/<track>/bank/<id>.yaml): checked generator output, frozen. */
function readBank(courseDir: string, id: string): PracticeItem[] | undefined {
  const f = path.join(courseDir, '..', 'bank', `${id}.yaml`);
  return existsSync(f) ? ((parse(readFileSync(f, 'utf8')) ?? []) as PracticeItem[]) : undefined;
}

/** Prove it items: content/<track>/proveit/<module>.yaml, `items:` list. Never shown in practice or exams. */
function readProveit(courseDir: string, id: string): PracticeItem[] | undefined {
  const f = path.join(courseDir, '..', 'proveit', `${id}.yaml`);
  return existsSync(f) ? ((parse(readFileSync(f, 'utf8'))?.items ?? []) as PracticeItem[]) : undefined;
}

/** Items kept in their own file (content/<track>/items/<module>.yaml, `items:` list), as the CKA track does. */
function readItems(courseDir: string, id: string): any[] {
  const f = path.join(courseDir, '..', 'items', `${id}.yaml`);
  if (!existsSync(f)) return [];
  return ((parse(readFileSync(f, 'utf8'))?.items ?? []) as any[]).map((it) => {
    if (it.type !== 'lab' || it.lab !== CLUSTER_LAB) return it;
    // Setup scripts run from the lab template (labs/cka-cluster/tasks), never from here; solutions are for the self-test.
    const { setup: _s, solution: _sol, ...rest } = it;
    return { ...rest, task: labTaskId(id, it.id) };
  });
}

function readLesson(courseDir: string, id: string): string | undefined {
  const f = path.join(courseDir, '..', 'reading', `${id}.md`);
  return existsSync(f) ? readFileSync(f, 'utf8').trim() : undefined;
}

export function loadCourse(track: string): Course | undefined {
  if (cache.has(track)) return cache.get(track);
  const dir = path.join(contentDir(), track, 'course');
  if (!existsSync(dir)) return undefined;
  const files = readdirSync(dir).filter((f) => f.endsWith('.yaml')).sort();
  const chapters: ChapterDef[] = files.map((f) => {
    const raw = parse(readFileSync(path.join(dir, f), 'utf8'));
    return {
      id: raw.id,
      title: raw.title,
      summary: raw.summary,
      modules: (raw.modules ?? []).map((m: any) => {
        const bank = readBank(dir, m.id);
        const gens = (m.generators ?? []).map((g: any) => (typeof g === 'string' ? { type: g } : g));
        return {
        id: m.id,
        title: m.title,
        summary: m.summary,
        objectives: m.objectives ?? [],
        exam: m.exam,
        lesson: m.lesson,
        topology: m.topology,
        lab: m.lab,
        target: m.target ?? 100,
        optional: m.optional === true,
        reading: readLesson(dir, m.id),
        // With a bank, practice uses only fixed questions: the generators' checked output is already in it.
        generators: bank ? [] : gens,
        bankFrom: bank ? gens : undefined,
        items: [...(m.items ?? []), ...readItems(dir, m.id), ...(bank ?? [])].flatMap((it: any) => expandParts({ ...it, id: `${m.id}/${it.id}` })).map(shuffleMcq),
        proveit: readProveit(dir, m.id)?.map((it: any) => shuffleMcq({ ...it, ...(it.type === 'free' && !it.rubric && it.points ? { rubric: it.points.join(' ') } : {}), id: `${m.id}/prove-${it.id}` })),
      };
      }),
    };
  });
  const course = { track, title: TRACK_TITLES[track] ?? track.toUpperCase(), chapters };
  validate(course);
  cache.set(track, course);
  return course;
}

export const TRACK_TITLES: Record<string, string> = { ccna: 'CCNA', cka: 'CKA' };

export function findModule(track: string, moduleId: string) {
  const c = loadCourse(track);
  for (const ch of c?.chapters ?? []) for (const m of ch.modules) if (m.id === moduleId) return { chapter: ch, module: m };
  return undefined;
}

/** Throws on content mistakes so they are caught by tests, not by a learner. */
export function validate(c: Course) {
  const ids = new Set<string>();
  for (const ch of c.chapters)
    for (const m of ch.modules) {
      if (!m.id || ids.has(m.id)) throw new Error(`Duplicate or missing module id ${m.id}`);
      ids.add(m.id);
      for (const g of m.generators) if (!generators[g.type]) throw new Error(`${m.id}: unknown generator ${g.type}`);
      if (m.topology && !builtinTopologies[m.topology]) throw new Error(`${m.id}: unknown topology ${m.topology}`);
      const itemIds = new Set<string>();
      for (const it of [...m.items, ...(m.proveit ?? [])]) {
        if (itemIds.has(it.id)) throw new Error(`${m.id}: duplicate item ${it.id}`);
        itemIds.add(it.id);
        checkItem(m, it);
      }
      for (const it of m.proveit ?? []) {
        if (!['mcq', 'short', 'multi', 'match', 'order', 'free'].includes(it.type)) throw new Error(`${it.id}: Prove it items must be auto-graded or free`);
        if (it.type === 'free' && (!it.points || it.points.length < 2 || it.points.length > 4)) throw new Error(`${it.id}: Prove it explain items need 2-4 points`);
        if (it.chain || it.parts) throw new Error(`${it.id}: Prove it items stand alone (no chains)`);
      }
    }
}

function checkItem(m: ModuleDef, it: PracticeItem) {
  if (!it.prompt) throw new Error(`${it.id}: no prompt`);
  if (it.topology && !builtinTopologies[it.topology]) throw new Error(`${it.id}: unknown topology ${it.topology}`);
  if (it.type === 'mcq' && (!it.options?.length || typeof it.answer !== 'number' || it.answer >= it.options.length)) throw new Error(`${it.id}: bad mcq answer`);
  if (it.type === 'short' && (it.answer === undefined || it.answer === '')) throw new Error(`${it.id}: short item needs answer`);
  if (it.type === 'lab' && (!it.checks?.length || !(it.lab ?? m.lab))) throw new Error(`${it.id}: lab item needs lab and checks`);
  if (it.type === 'free' && !it.rubric) throw new Error(`${it.id}: free item needs a rubric`);
  if (it.type === 'multi' && (!it.options || !Array.isArray(it.answer) || (it.answer as number[]).length < 2 || (it.answer as number[]).some((i) => !(i >= 0 && i < it.options!.length)))) throw new Error(`${it.id}: bad multi answer`);
  if (it.notes && (it.type === 'mcq' || it.type === 'multi') && it.notes.length !== it.options!.length) throw new Error(`${it.id}: notes must match options`);
  if (it.type === 'order' && (!it.steps || it.steps.length < 3 || new Set(it.steps).size !== it.steps.length)) throw new Error(`${it.id}: order needs 3+ distinct steps`);
  if (it.type === 'match' && (!it.pairs || it.pairs.length < 3 || new Set(it.pairs.map((p) => p[1])).size !== it.pairs.length)) throw new Error(`${it.id}: match needs 3+ pairs with distinct right sides`);
}

