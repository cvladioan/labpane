// Content checker for the CKA track (rules in docs/cka-authoring.md).
//   npx tsx src/tools/cka-validate.ts [module-id ...] [--quiet]
// Exit code 1 when any module has errors.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { allowedCheck, NODES } from '../k8s/allow.js';
import { parseKubectl } from '../practice/kubectl.js';
import { SHAPES } from '../practice/types.js';

const root = path.resolve(process.env.LABPANE_CONTENT ?? 'content', 'cka');
const args = process.argv.slice(2);
const quiet = args.includes('--quiet');
const wanted = args.filter((a) => !a.startsWith('--'));

const modules: { id: string; title: string; chapter: string }[] = [];
for (const f of readdirSync(path.join(root, 'course')).filter((x) => x.endsWith('.yaml')).sort()) {
  const c = parse(readFileSync(path.join(root, 'course', f), 'utf8'));
  for (const m of c.modules) modules.push({ id: m.id, title: m.title, chapter: c.id });
}
const CONCEPT = new Set(['c01-architecture', 'c03-infra', 'c03-ha', 'c04-pod-network', 'c07-exam-skills']);
const FEW_INCIDENTS = new Set(['c03-ha', 'c01-architecture', 'c07-exam-skills']);
const NODE_SET = new Set<string>(NODES);

let failed = 0;
const incidentIds = new Map<string, string>();
const prompts = new Map<string, string>();

function load(file: string, errors: string[]): any {
  if (!existsSync(file)) return undefined;
  try {
    const doc = parse(readFileSync(file, 'utf8'));
    checkShapes(path.relative(root, file), doc, errors);
    return doc;
  } catch (e: any) {
    errors.push(`${path.relative(root, file)}: YAML error: ${String(e.message).split('\n')[0]}`);
    return null;
  }
}

/** YAML slips: an unquoted ": " turns a list entry into a map, and a quoted "key: value" line inside an
 *  embedded manifest turns a field into a string. Both pass a casual read, so check every file for them. */
const TEXT_LISTS = new Set(['options', 'notes', 'steps', 'hints', 'points', 'rubric', 'accept']);
const QUOTED_FIELD = /^\s*-\s+(["'])[A-Za-z][\w.\/-]*:\s[^\n]*\1\s*$/m;
function checkShapes(where: string, node: any, errors: string[], key = ''): void {
  if (Array.isArray(node)) {
    if (TEXT_LISTS.has(key)) node.forEach((x, i) => {
      if (typeof x !== 'string' && typeof x !== 'number') errors.push(`${where}: ${key}[${i}] is not text (quote entries that contain ": ")`);
    });
    if (key === 'pairs') node.forEach((p, i) => {
      if (!Array.isArray(p) || !p.every((x) => typeof x === 'string')) errors.push(`${where}: pairs[${i}] must be two strings`);
    });
    node.forEach((x) => checkShapes(where, x, errors, key === 'pairs' ? '' : key));
  } else if (node && typeof node === 'object') {
    const id = typeof node.id === 'string' ? `${where} ${node.id}` : where;
    for (const [k, v] of Object.entries(node)) checkShapes(id, v, errors, k);
  } else if (typeof node === 'string' && /setup|solution|controlplane|worker|exhibit|prompt|explain/.test(key)) {
    const m = node.match(QUOTED_FIELD);
    if (m) errors.push(`${where}: ${key} has a quoted YAML field line (${m[0].trim()}): a manifest field turned into a string`);
  }
}

function checkChecks(where: string, checks: any, errors: string[]) {
  if (!Array.isArray(checks) || checks.length < 1) return errors.push(`${where}: needs checks`);
  if (checks.length > 6) errors.push(`${where}: more than 6 checks`);
  for (const c of checks) {
    if (!NODE_SET.has(c?.node)) errors.push(`${where}: check node must be controlplane or worker (got ${c?.node})`);
    if (typeof c?.command !== 'string' || !allowedCheck(c.command)) errors.push(`${where}: check command not allowed: ${c?.command}`);
    if (typeof c?.expect !== 'string') errors.push(`${where}: check needs expect (regex string)`);
    else {
      try {
        new RegExp(c.expect, 'm');
      } catch {
        errors.push(`${where}: bad regex ${c.expect}`);
      }
    }
    if (!c?.label) errors.push(`${where}: check needs a label`);
    if (c?.points !== undefined && (!Number.isInteger(c.points) || c.points < 1 || c.points > 5)) errors.push(`${where}: check points must be 1-5`);
    if (c?.node === 'worker' && /^kubectl\b/.test(c?.command ?? '') && !/--kubeconfig/.test(c.command)) errors.push(`${where}: kubectl on worker has no admin kubeconfig; run it on controlplane`);
  }
}

function checkScripts(where: string, setup: any, solution: any, errors: string[]) {
  if (!setup || typeof setup !== 'object') errors.push(`${where}: needs setup: {controlplane: script}`);
  else for (const [n, s] of Object.entries(setup)) {
    if (!NODE_SET.has(n)) errors.push(`${where}: setup node ${n}`);
    if (typeof s !== 'string' || !s.trim()) errors.push(`${where}: setup.${n} must be a script`);
    else if (/\/etc\/kubernetes\/pki\/[^\s]*\s*$|rm -rf \/var\/lib\/etcd|kubectl delete node|k delete node/m.test(s as string) && /\brm\b|>\s*\/etc\/kubernetes\/pki|delete node/.test(s as string)) errors.push(`${where}: setup must not touch pki, etcd data or delete nodes`);
  }
  if (!solution || typeof solution !== 'object') errors.push(`${where}: needs solution: {controlplane: [lines]}`);
  else for (const [n, s] of Object.entries(solution)) {
    if (!NODE_SET.has(n)) errors.push(`${where}: solution node ${n}`);
    if (!Array.isArray(s) || !s.length || !s.every((x) => typeof x === 'string')) errors.push(`${where}: solution.${n} must be a list of shell lines`);
    else if (s.some((x) => /\bkubectl edit\b|\bk edit\b|\bvi(m)? /.test(x as string))) errors.push(`${where}: solution must be non-interactive (no edit/vim)`);
  }
}

function validate(mod: { id: string; title: string }) {
  const errors: string[] = [];
  const warns: string[] = [];
  const id = mod.id;
  // 1. lesson
  const rf = path.join(root, 'reading', `${id}.md`);
  let headings = new Set<string>();
  let words = 0;
  if (!existsSync(rf)) errors.push('reading missing');
  else {
    const md = readFileSync(rf, 'utf8');
    words = md.split(/\s+/).filter(Boolean).length;
    // Comments and shell prompts inside code fences are not headings.
    const prose = md.replace(/^(```|~~~)[\s\S]*?^\1[^\n]*$/gm, '');
    headings = new Set([...prose.matchAll(/^### (.+)$/gm)].map((m) => m[1].trim()));
    if (/^#{1,2} /m.test(prose)) errors.push('reading: use ### headings only');
    if (words < 1000) errors.push(`reading: ${words} words (min 1,200)`);
    else if (words < 1200 || words > 2600) warns.push(`reading: ${words} words (aim 1,200-2,600)`);
    if (headings.size < 5) errors.push(`reading: ${headings.size} sections (5-9)`);
    if (![...headings].some((h) => /exam traps/i.test(h))) errors.push('reading: no "Exam traps" section');
    if (![...headings].some((h) => /do it fast/i.test(h))) errors.push('reading: no "Do it fast" section');
  }
  // 2. items
  const doc = load(path.join(root, 'items', `${id}.yaml`), errors);
  const items: any[] = doc?.items ?? [];
  if (doc === undefined) errors.push('items file missing');
  const ids = new Set<string>();
  let steps = 0;
  const byType: Record<string, number> = {};
  const byLevel: Record<number, number> = {};
  const byShape: Record<string, number> = {};
  let exhibits = 0;
  let labs = 0;
  let free = 0;
  const checkAnswerFields = (it: any, where: string) => {
    switch (it.type) {
      case 'mcq':
      case 'multi': {
        if (!Array.isArray(it.options) || it.options.length < 3 || it.options.length > 6) errors.push(`${where}: 3-6 options`);
        else {
          if (it.type === 'mcq' && it.answer !== 0) errors.push(`${where}: mcq answer must be 0 (right option first)`);
          if (it.type === 'multi' && (!Array.isArray(it.answer) || it.answer.length < 2)) errors.push(`${where}: multi answer must list >=2 indexes`);
          if (!Array.isArray(it.notes) || it.notes.length !== it.options.length) warns.push(`${where}: notes should have one entry per option`);
          const right = (it.type === 'mcq' ? [0] : (it.answer as number[])).map((i: number) => String(it.options[i] ?? '').length);
          const wrong = it.options.filter((_: any, i: number) => !(it.type === 'mcq' ? [0] : it.answer).includes(i)).map((o: any) => String(o).length);
          const r = Math.max(...right) / Math.max(1, Math.max(...wrong));
          if (r > 1.5) errors.push(`${where}: right option is ${r.toFixed(1)}x the longest wrong one`);
          else if (r > 1.3) warns.push(`${where}: right option ${r.toFixed(1)}x longest wrong one`);
          if (it.options.some((o: any) => /all of the above|none of the above/i.test(String(o)))) errors.push(`${where}: no all/none of the above`);
          if (new Set(it.options.map(String)).size !== it.options.length) errors.push(`${where}: duplicate options`);
        }
        break;
      }
      case 'short': {
        if (!['kubectl', 'text', 'number'].includes(it.kind)) errors.push(`${where}: short kind must be kubectl, text or number`);
        if (!Array.isArray(it.answer) || !it.answer.length) errors.push(`${where}: short answer must be a non-empty list`);
        else if (it.kind === 'kubectl') for (const a of it.answer) if (!parseKubectl(String(a))?.words.length) errors.push(`${where}: answer does not parse as kubectl: ${a}`);
        else if (it.kind === 'number') for (const a of it.answer) if (Number.isNaN(Number(String(a).replace(/[, ]/g, '')))) errors.push(`${where}: not a number: ${a}`);
        break;
      }
      case 'order':
        if (!Array.isArray(it.steps) || it.steps.length < 3 || it.steps.length > 8) errors.push(`${where}: order needs 3-8 steps`);
        else if (new Set(it.steps).size !== it.steps.length) errors.push(`${where}: duplicate steps`);
        break;
      case 'match':
        if (!Array.isArray(it.pairs) || it.pairs.length < 3 || it.pairs.length > 7 || !it.pairs.every((p: any) => Array.isArray(p) && p.length === 2)) errors.push(`${where}: match needs 3-7 [left, right] pairs`);
        else if (new Set(it.pairs.map((p: any) => String(p[1]))).size !== it.pairs.length) errors.push(`${where}: match right sides must differ`);
        break;
      case 'free':
        if (!it.rubric && !where.startsWith('proveit')) errors.push(`${where}: free needs rubric`);
        break;
      case 'lab':
        break;
      default:
        errors.push(`${where}: unknown type ${it.type}`);
    }
  };
  for (const it of items) {
    const where = `items ${it?.id}`;
    if (!it?.id || !/^[a-z][a-z0-9]*$/i.test(String(it.id))) errors.push(`item id ${it?.id}: letters+digits only`);
    if (ids.has(it.id)) errors.push(`${where}: duplicate id`);
    ids.add(it.id);
    if (![1, 2, 3, 4].includes(it.level)) errors.push(`${where}: level 1-4`);
    if (!SHAPES.includes(it.shape)) errors.push(`${where}: shape ${it.shape}`);
    if (!it.concept) warns.push(`${where}: no concept`);
    if (!it.read || !headings.has(String(it.read).trim())) errors.push(`${where}: read "${it.read}" is not a lesson heading`);
    if (typeof it.prompt !== 'string' || it.prompt.trim().length < 10) errors.push(`${where}: prompt`);
    const key = (String(it.prompt ?? '') + JSON.stringify([it.options, it.pairs, it.steps, it.answer])).trim().toLowerCase().replace(/\s+/g, ' ');
    if (key && prompts.has(key)) errors.push(`${where}: same prompt as ${prompts.get(key)}`);
    prompts.set(key, `${id}/${it.id}`);
    if (/```/.test(it.prompt ?? '')) exhibits++;
    byLevel[it.level] = (byLevel[it.level] ?? 0) + 1;
    byShape[it.shape] = (byShape[it.shape] ?? 0) + 1;
    if (it.type === 'lab') {
      labs++;
      steps++;
      byType.lab = (byType.lab ?? 0) + 1;
      if (it.lab !== 'cka-cluster') errors.push(`${where}: lab must be cka-cluster`);
      if (it.start && !NODE_SET.has(it.start)) errors.push(`${where}: start must be controlplane or worker`);
      checkScripts(where, it.setup, it.solution, errors);
      checkChecks(where, it.checks, errors);
      if (!Array.isArray(it.hints) || it.hints.length < 1) warns.push(`${where}: no hints`);
      if (!it.explain) warns.push(`${where}: no explain`);
      continue;
    }
    if (it.parts) {
      if (!Array.isArray(it.parts) || it.parts.length < 2 || it.parts.length > 4) errors.push(`${where}: parts 2-4`);
      for (const [k, p] of (it.parts ?? []).entries()) {
        const w = `${where}.${k + 1}`;
        checkAnswerFields(p, w);
        if (!p.prompt) errors.push(`${w}: prompt`);
        if (!p.explain) warns.push(`${w}: no explain`);
        byType[p.type] = (byType[p.type] ?? 0) + 1;
        steps++;
      }
      continue;
    }
    checkAnswerFields(it, where);
    if (it.type === 'free') free++;
    if (it.type !== 'free' && !it.explain) warns.push(`${where}: no explain`);
    byType[it.type] = (byType[it.type] ?? 0) + 1;
    steps++;
  }
  if (doc) {
    if (steps < 95) errors.push(`items: ${steps} steps (target ~100, min 95)`);
    if (steps > 125) warns.push(`items: ${steps} steps (target ~100)`);
    const mcqShare = (byType.mcq ?? 0) / Math.max(1, steps);
    if (mcqShare > 0.27) errors.push(`items: single-answer mcq ${(mcqShare * 100).toFixed(0)}% (max 25%)`);
    const minLabs = CONCEPT.has(id) ? 5 : 10;
    if (labs < minLabs) errors.push(`items: ${labs} lab tasks (min ${minLabs})`);
    if (exhibits < 8) errors.push(`items: ${exhibits} items with an exhibit (min 8)`);
    if (free > 5) errors.push(`items: ${free} free items (max 5)`);
    const n = items.length;
    const lv = (l: number) => (byLevel[l] ?? 0) / Math.max(1, n);
    if (lv(1) > 0.25 || lv(4) < 0.12 || lv(3) + lv(4) < 0.4) warns.push(`items: level mix L1 ${(lv(1) * 100).toFixed(0)}% L2 ${(lv(2) * 100).toFixed(0)}% L3 ${(lv(3) * 100).toFixed(0)}% L4 ${(lv(4) * 100).toFixed(0)}% (aim 15/35/30/20)`);
    if (Object.keys(byShape).length < 7) warns.push(`items: only ${Object.keys(byShape).length} shapes`);
    if ((byType.short ?? 0) < 15) warns.push(`items: ${byType.short ?? 0} short answers (aim 20+, mostly kubectl)`);
  }
  // 3. flashcards
  const ff = path.join(root, 'flashcards', `${id}.txt`);
  let cards = 0;
  if (!existsSync(ff)) errors.push('flashcards missing');
  else {
    const lines = readFileSync(ff, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines[0]?.startsWith('# ')) errors.push('flashcards: first line must be "# title"');
    for (const l of lines.slice(1)) {
      if (l.startsWith('#')) continue;
      if (!/ :: /.test(l)) errors.push(`flashcards: no " :: " in: ${l.slice(0, 60)}`);
      else cards++;
    }
    if (cards < 30) errors.push(`flashcards: ${cards} (min 30)`);
  }
  // 4. prove it
  const pv = load(path.join(root, 'proveit', `${id}.yaml`), errors);
  if (pv === undefined) errors.push('proveit missing');
  else if (pv) {
    const ps: any[] = pv.items ?? [];
    if (ps.length !== 12) errors.push(`proveit: ${ps.length} items (exactly 12)`);
    const frees = ps.filter((p) => p.type === 'free');
    if (frees.length !== 2) errors.push(`proveit: ${frees.length} free items (exactly 2)`);
    for (const p of frees) if (!Array.isArray(p.points) || p.points.length < 3) errors.push(`proveit ${p.id}: free needs 3-4 points`);
    ps.forEach((p, i) => {
      if (p.id !== `p${i + 1}`) errors.push(`proveit: id ${p.id} should be p${i + 1}`);
      if (p.type === 'lab') errors.push(`proveit ${p.id}: no lab items`);
      if (![3, 4].includes(p.level)) errors.push(`proveit ${p.id}: level 3-4`);
      if (p.type !== 'free') checkAnswerFields(p, `proveit ${p.id}`);
      const key = String(p.prompt ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (prompts.has(key)) errors.push(`proveit ${p.id}: same prompt as ${prompts.get(key)}`);
    });
  }
  // 5. incidents
  const inc = load(path.join(root, 'incidents', `${id}.yaml`), errors);
  let incidents = 0;
  if (inc === undefined) errors.push('incidents missing');
  else if (inc) {
    if (inc.module !== id) errors.push(`incidents: module must be ${id}`);
    const list: any[] = inc.incidents ?? [];
    incidents = list.length;
    const min = FEW_INCIDENTS.has(id) ? 2 : 3;
    if (list.length < min || list.length > 6) errors.push(`incidents: ${list.length} (${min}-6)`);
    for (const x of list) {
      const w = `incident ${x.id}`;
      if (!/^k-[a-z0-9-]+$/.test(String(x.id))) errors.push(`${w}: id must be k-kebab-case`);
      if (incidentIds.has(x.id)) errors.push(`${w}: duplicate id (also in ${incidentIds.get(x.id)})`);
      incidentIds.set(x.id, id);
      for (const f of ['title', 'ticket', 'cause', 'find']) if (!x[f]) errors.push(`${w}: needs ${f}`);
      if (!['easy', 'medium', 'hard'].includes(x.level)) errors.push(`${w}: level`);
      if (typeof x.minutes !== 'number') errors.push(`${w}: minutes`);
      if (x.lab !== 'cka-cluster') errors.push(`${w}: lab must be cka-cluster`);
      if (!Array.isArray(x.hints) || x.hints.length !== 3) errors.push(`${w}: exactly 3 hints`);
      checkScripts(w, x.setup, x.solution, errors);
      checkChecks(w, x.checks, errors);
    }
  }
  const summary = `${id}: ${words}w, ${steps} steps (${Object.entries(byType).map(([k, v]) => `${k} ${v}`).join(', ')}), L1-4 ${[1, 2, 3, 4].map((l) => byLevel[l] ?? 0).join('/')}, ${labs} labs, ${exhibits} exhibits, ${cards} cards, ${incidents} incidents`;
  console.log((errors.length ? '✗ ' : '✓ ') + summary);
  for (const e of errors) console.log('   ERROR ' + e);
  if (!quiet) for (const w of warns) console.log('   warn  ' + w);
  if (errors.length) failed++;
}

/** Hands-on mock exams: 17 coexisting tasks set up after one heal, graded once at the end. */
const SHARED_CHANGE = /\b(cordon|uncordon|drain)\b|\b(k|kubectl)\s+(taint|label)\s+(node|nodes|no)\b|systemctl\s+(stop|restart|disable|mask)\s+(kubelet|containerd)|\/etc\/kubernetes\/manifests\/(kube-|etcd)|-n kube-system\s+(delete|edit|patch|scale|set|apply)|\/var\/lib\/kubelet\/config\.yaml\s*$|containerd\/config\.toml|storageclass\.kubernetes\.io\/is-default-class/m;
const DOMAINS = ['storage', 'troubleshooting', 'workloads', 'cluster', 'networking'];
function validateExams() {
  const dir = path.join(root, 'exams');
  if (!existsSync(dir)) return console.log('no exams yet');
  const seenTitles = new Set<string>();
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.yaml')).sort()) {
    const errors: string[] = [];
    const doc = load(path.join(dir, f), errors);
    const id = f.replace(/\.yaml$/, '');
    if (!doc) { console.log(`✗ exams/${f}: cannot read`); for (const e of errors) console.log('   ERROR ' + e); failed++; continue; }
    if (doc.exam !== id) errors.push(`exam must be ${id}`);
    if (!/^e\d+$/.test(id)) errors.push('exam id must be eN');
    if (!doc.title) errors.push('needs title');
    if (doc.minutes !== 120) errors.push('minutes must be 120');
    const tasks: any[] = doc.tasks ?? [];
    if (tasks.length !== 17) errors.push(`${tasks.length} tasks (need 17)`);
    let sum = 0;
    const byDomain: Record<string, number> = {};
    tasks.forEach((t, i) => {
      const w = `${id} ${t.id}`;
      if (t.id !== `t${i + 1}`) errors.push(`${w}: ids must be t1..t17 in order`);
      if (!DOMAINS.includes(t.domain)) errors.push(`${w}: domain must be one of ${DOMAINS.join('/')}`);
      byDomain[t.domain] = (byDomain[t.domain] ?? 0) + (t.weight ?? 0);
      if (!Number.isInteger(t.weight) || t.weight < 2 || t.weight > 13) errors.push(`${w}: weight 2-13`);
      sum += t.weight ?? 0;
      for (const k of ['title', 'task', 'explain']) if (typeof t[k] !== 'string' || !t[k].trim()) errors.push(`${w}: needs ${k}`);
      if (seenTitles.has(t.title)) errors.push(`${w}: title repeats another exam task`);
      seenTitles.add(t.title);
      checkScripts(w, t.setup, t.solution, errors);
      checkChecks(w, t.checks, errors);
      if (Array.isArray(t.checks) && t.checks.length > 8) errors.push(`${w}: at most 8 checks`);
      const prefix = `${id}-${t.id}-`;
      const text = [...Object.values(t.setup ?? {}), ...Object.values(t.solution ?? {}).flat()].join('\n');
      const m = text.match(SHARED_CHANGE);
      if (m) errors.push(`${w}: changes something shared (${m[0].trim()}): exam tasks must coexist`);
      for (const ns of text.matchAll(/fresh_ns\s+([\w.-]+)/g)) if (!ns[1].startsWith(prefix)) errors.push(`${w}: namespace ${ns[1]} must start with ${prefix}`);
      for (const ns of text.matchAll(/(?:\s-n\s+|--namespace[= ]|namespace:\s+)([a-z0-9][\w.-]*)/g))
        if (!ns[1].startsWith(prefix) && !['default', 'kube-system', 'kube-public', 'traefik'].includes(ns[1])) errors.push(`${w}: namespace ${ns[1]} must start with ${prefix}`);
      for (const a of text.matchAll(/\/opt\/answers\/([\w.-]+)/g)) if (!a[1].startsWith(prefix)) errors.push(`${w}: answer file ${a[1]} must start with ${prefix}`);
    });
    if (sum !== 100) errors.push(`weights sum to ${sum} (need 100)`);
    const want: Record<string, [number, number]> = { troubleshooting: [24, 36], cluster: [19, 31], networking: [14, 26], workloads: [10, 20], storage: [6, 14] };
    for (const [d, [lo, hi]] of Object.entries(want)) if ((byDomain[d] ?? 0) < lo || (byDomain[d] ?? 0) > hi) errors.push(`${d} weight ${byDomain[d] ?? 0}% (want ${lo}-${hi})`);
    console.log((errors.length ? '✗ ' : '✓ ') + `exams/${f}: ${tasks.length} tasks, ` + Object.entries(byDomain).map(([d, n]) => `${d} ${n}%`).join(', '));
    for (const e of errors) console.log('   ERROR ' + e);
    if (errors.length) failed++;
  }
}

const targets = wanted.length ? modules.filter((m) => wanted.includes(m.id)) : modules;
if (wanted.length && targets.length !== wanted.length) {
  console.error('Unknown module(s):', wanted.filter((w) => !modules.some((m) => m.id === w)).join(', '));
  process.exit(2);
}
// Load every module's prompts first so duplicates across modules are caught whatever was asked for.
if (!args.includes('--exams')) for (const m of targets) validate(m);
if (args.includes('--exams') || !wanted.length) validateExams();
process.exit(failed ? 1 : 0);
