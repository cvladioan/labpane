// Cluster lab tasks of the CKA track: lab items and incidents that run on the kind cluster ("cka-cluster").
// Their setup scripts are copied into the lab template (labs/cka-cluster/tasks) by src/tools/cka-tasks.ts.
import path from 'node:path';

export const CLUSTER_LAB = 'cka-cluster';

export interface ClusterTask {
  id: string; // task id the helper knows: <module>-<item> or the incident id
  source: string;
  setup: Record<string, string>; // node -> script
  solution: Record<string, string[]>;
  checks: { node: string; command: string; expect: string; absent?: boolean; label: string }[];
}

/** Task id of a lab item: module + item id, lowercase, safe for a file name. */
export const labTaskId = (module: string, itemId: string) => `${module}-${itemId}`.toLowerCase().replace(/[^a-z0-9-]/g, '-');

export function clusterTasks(
  contentDir: string,
  readYaml: (f: string) => any,
  readdir: (d: string) => string[],
  exists: (f: string) => boolean,
): ClusterTask[] {
  const root = path.join(contentDir, 'cka');
  const tasks: ClusterTask[] = [];
  const itemsDir = path.join(root, 'items');
  if (exists(itemsDir))
    for (const f of readdir(itemsDir).filter((x) => x.endsWith('.yaml')).sort()) {
      const module = f.replace(/\.yaml$/, '');
      for (const it of readYaml(path.join(itemsDir, f))?.items ?? []) {
        if (it.type !== 'lab' || it.lab !== CLUSTER_LAB || !it.setup) continue;
        tasks.push({ id: labTaskId(module, it.id), source: `items/${f} ${it.id}`, setup: it.setup, solution: it.solution ?? {}, checks: it.checks ?? [] });
      }
    }
  const incDir = path.join(root, 'incidents');
  if (exists(incDir))
    for (const f of readdir(incDir).filter((x) => x.endsWith('.yaml')).sort()) {
      for (const inc of readYaml(path.join(incDir, f))?.incidents ?? []) {
        if (inc.lab !== CLUSTER_LAB) continue;
        tasks.push({ id: inc.id, source: `incidents/${f} ${inc.id}`, setup: inc.setup ?? {}, solution: inc.solution ?? {}, checks: inc.checks ?? [] });
      }
    }
  return tasks;
}
