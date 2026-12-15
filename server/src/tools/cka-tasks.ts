// Writes the CKA lab tasks' setup scripts and self-test data into labs/cka-cluster/tasks/, where the root-owned
// lab helper can run them (it never runs scripts from the app container).
//   npx tsx src/tools/cka-tasks.ts          write the files
//   npx tsx src/tools/cka-tasks.ts --check  exit 1 if the files are out of date
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { clusterTasks } from '../k8s/tasks.js';

const content = path.resolve(process.env.LABPANE_CONTENT ?? 'content');
const out = path.resolve(process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? path.join('..', 'labs', 'cka-cluster', 'tasks'));
const check = process.argv.includes('--check');

const files = new Map<string, string>();
for (const t of clusterTasks(content, (f) => parse(readFileSync(f, 'utf8')), readdirSync, existsSync)) {
  for (const [node, script] of Object.entries(t.setup)) files.set(`${t.id}.${node}.sh`, `# ${t.source}\n${script.trimEnd()}\n`);
  files.set(`${t.id}.test.json`, JSON.stringify({ id: t.id, source: t.source, checks: t.checks, solution: t.solution }, null, 1) + '\n');
}

if (check) {
  const have = existsSync(out) ? readdirSync(out) : [];
  const stale = [...files].filter(([f, s]) => !existsSync(path.join(out, f)) || readFileSync(path.join(out, f), 'utf8') !== s).map(([f]) => f);
  const extra = have.filter((f) => !files.has(f));
  if (stale.length || extra.length) {
    console.error(`labs/cka-cluster/tasks is out of date (${stale.length} changed, ${extra.length} extra). Run: npx tsx src/tools/cka-tasks.ts`);
    process.exit(1);
  }
  console.log(`${files.size} task files up to date`);
} else {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const [f, s] of files) writeFileSync(path.join(out, f), s);
  console.log(`wrote ${files.size} files to ${out}`);
}
