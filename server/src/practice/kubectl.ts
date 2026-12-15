// Grading typed kubectl commands: two commands match when they do the same thing as written, whatever the
// flag order, short or long flag names, resource short names, "res/name" or "res name", or "--f v" vs "--f=v".
import { splitCommand } from '../k8s/allow.js';

const RESOURCES: Record<string, string> = {};
const alias = (canon: string, ...names: string[]) => {
  for (const n of [canon, ...names]) RESOURCES[n] = canon;
};
alias('pods', 'pod', 'po');
alias('deployments', 'deployment', 'deploy');
alias('services', 'service', 'svc');
alias('namespaces', 'namespace', 'ns');
alias('configmaps', 'configmap', 'cm');
alias('secrets', 'secret');
alias('serviceaccounts', 'serviceaccount', 'sa');
alias('nodes', 'node', 'no');
alias('persistentvolumes', 'persistentvolume', 'pv');
alias('persistentvolumeclaims', 'persistentvolumeclaim', 'pvc');
alias('daemonsets', 'daemonset', 'ds');
alias('statefulsets', 'statefulset', 'sts');
alias('replicasets', 'replicaset', 'rs');
alias('ingresses', 'ingress', 'ing');
alias('networkpolicies', 'networkpolicy', 'netpol');
alias('cronjobs', 'cronjob', 'cj');
alias('jobs', 'job');
alias('horizontalpodautoscalers', 'horizontalpodautoscaler', 'hpa');
alias('poddisruptionbudgets', 'poddisruptionbudget', 'pdb');
alias('storageclasses', 'storageclass', 'sc');
alias('customresourcedefinitions', 'customresourcedefinition', 'crd', 'crds');
alias('endpoints', 'endpoint', 'ep');
alias('endpointslices', 'endpointslice');
alias('events', 'event', 'ev');
alias('roles', 'role');
alias('rolebindings', 'rolebinding');
alias('clusterroles', 'clusterrole');
alias('clusterrolebindings', 'clusterrolebinding');
alias('limitranges', 'limitrange', 'limits');
alias('resourcequotas', 'resourcequota', 'quota');
alias('priorityclasses', 'priorityclass', 'pc');
alias('certificatesigningrequests', 'certificatesigningrequest', 'csr');
alias('replicationcontrollers', 'replicationcontroller', 'rc');
alias('gateways', 'gateway', 'gtw');
alias('httproutes', 'httproute');
alias('gatewayclasses', 'gatewayclass');
alias('ingressclasses', 'ingressclass');
alias('volumeattachments', 'volumeattachment');
alias('leases', 'lease');
alias('componentstatuses', 'componentstatus', 'cs');

// Short flag -> long flag. "-p" depends on the verb (patch: --patch, logs: --previous, exec: n/a).
const SHORT: Record<string, string> = {
  '-n': '--namespace', '-o': '--output', '-l': '--selector', '-f': '--filename', '-c': '--container',
  '-A': '--all-namespaces', '-i': '--stdin', '-t': '--tty', '-w': '--watch', '-k': '--kustomize',
  '-R': '--recursive', '-L': '--label-columns', '-r': '--replicas',
};
const BOOL = new Set([
  '--all-namespaces', '--stdin', '--tty', '--rm', '--previous', '--follow', '--watch', '--overwrite', '--record',
  '--force', '--ignore-daemonsets', '--delete-emptydir-data', '--show-labels', '--all', '--recursive', '--now',
  '--local', '--wait', '--no-headers', '--containers', '--sort', '--watch-only', '--insecure-skip-tls-verify',
  '--disable-eviction', '--quiet', '--save-config', '--server-side', '--force-conflicts', '--prune', '--list',
  '--include-uninitialized', '--allow-missing-template-keys', '--privileged', '--attach', '--leave-stdin-open',
  '--timestamps', '--ignore-not-found', '--recursive', '--use-openapi-print-columns', '--show-kind',
]);
// "--flag" alone equals "--flag=true" for these booleans; "--dry-run" alone means client.
const flagValue = (name: string, v: string | undefined) => {
  if (name === '--dry-run') return v ?? 'client';
  if (BOOL.has(name)) return v === undefined || v === 'true' ? 'true' : v;
  return v ?? '';
};
const SAME: Record<string, string> = { '--output': '--output', '--image': '--image' };

export interface KubectlCanon {
  words: string[];
  flags: string[];
  tail: string[];
}

export function parseKubectl(input: string): KubectlCanon | null {
  const s = input.trim().replace(/^\$\s*/, '');
  const tokens = splitCommand(s) ?? s.split(/\s+/);
  if (!tokens.length) return null;
  if (tokens[0] === 'kubectl' || tokens[0] === 'k') tokens.shift();
  const words: string[] = [];
  const flags: string[] = [];
  let tail: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    let t = tokens[i];
    if (t === '--') {
      tail = tokens.slice(i + 1);
      break;
    }
    if (t.startsWith('-') && t.length > 1 && !/^-\d/.test(t)) {
      let name = t;
      let value: string | undefined;
      const eq = t.indexOf('=');
      if (eq > 0) {
        name = t.slice(0, eq);
        value = t.slice(eq + 1);
      }
      // combined short booleans: -it, -ti
      if (/^-[a-zA-Z]{2,}$/.test(name) && value === undefined && [...name.slice(1)].every((c) => SHORT['-' + c] && BOOL.has(SHORT['-' + c]))) {
        for (const c of name.slice(1)) flags.push(`${SHORT['-' + c]}=true`);
        continue;
      }
      if (name === '-p') name = words[0] === 'logs' ? '--previous' : '--patch';
      name = SHORT[name] ?? SAME[name] ?? name;
      if (value === undefined && !BOOL.has(name) && name !== '--dry-run') {
        const next = tokens[i + 1];
        if (next !== undefined && next !== '--' && !(next.startsWith('-') && next.length > 1 && !/^-\d/.test(next))) {
          value = next;
          i++;
        }
      }
      flags.push(`${name}=${flagValue(name, value)}`);
      continue;
    }
    // res/name -> res name; resource aliases -> canonical plural
    const slash = t.indexOf('/');
    if (slash > 0 && RESOURCES[t.slice(0, slash).toLowerCase()]) {
      words.push(RESOURCES[t.slice(0, slash).toLowerCase()], t.slice(slash + 1));
      continue;
    }
    const lower = t.toLowerCase();
    // "deployment.apps" style
    const dotted = lower.split('.')[0];
    if (RESOURCES[lower] || (lower.includes('.') && RESOURCES[dotted] && /\.(apps|batch|v1|networking|rbac|storage|policy|autoscaling)/.test(lower))) {
      t = RESOURCES[lower] ?? RESOURCES[dotted];
    }
    words.push(t);
  }
  // Comma lists of resources ("get deploy,svc"): canonical, sorted.
  const canonWords = words.map((w) =>
    /^[a-z]+(,[a-z]+)+$/.test(w) ? w.split(',').map((x) => RESOURCES[x] ?? x).sort().join(',') : w,
  );
  // key=value / key- arguments (label, annotate, set env) are a set, not a sequence.
  const kv = canonWords.filter((w, i) => i > 0 && /^[^=\s]+=.*$|^[a-z0-9./-]+-$/i.test(w) && !/^\d/.test(w)).sort();
  const pos = canonWords.filter((w, i) => !(i > 0 && /^[^=\s]+=.*$|^[a-z0-9./-]+-$/i.test(w) && !/^\d/.test(w)));
  return { words: [...pos, ...kv], flags: [...new Set(flags)].sort(), tail };
}

export function kubectlKey(input: string): string {
  const p = parseKubectl(input);
  if (!p) return input.trim().toLowerCase();
  return JSON.stringify([p.words, p.flags, p.tail]);
}

export const kubectlMatch = (expected: string, got: string) => kubectlKey(expected) === kubectlKey(got);
