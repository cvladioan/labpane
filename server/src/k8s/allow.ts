// Read-only commands that lab checks may run on a kind node. The host helper (helper/labpane_helper.py)
// enforces the same rules, because it is the trust boundary; this copy lets the content checker reject a
// check before it ships. Keep both in step (test vectors in src/k8s/allow.test.ts and helper/test_helper.py).

/** Split a command like a POSIX shell would (quotes, backslashes), refusing unquoted shell syntax (pipes,
 * redirects, substitutions): checks run without a shell, so those would not do what the author expects. */
export function splitCommand(s: string): string[] | null {
  const out: string[] = [];
  let cur = '';
  let has = false;
  let q: '"' | "'" | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q === "'") {
      if (c === "'") q = null;
      else cur += c;
      continue;
    }
    if (q === '"') {
      if (c === '"') q = null;
      else if (c === '\\' && i + 1 < s.length && '"\\$`'.includes(s[i + 1])) cur += s[++i];
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') {
      q = c;
      has = true;
    } else if (c === '\\' && i + 1 < s.length) {
      cur += s[++i];
      has = true;
    } else if (/\s/.test(c)) {
      if (has) out.push(cur);
      cur = '';
      has = false;
    } else if ('|&;<>()$`'.includes(c)) {
      return null;
    } else {
      cur += c;
      has = true;
    }
  }
  if (q) return null;
  if (has) out.push(cur);
  return out;
}

const KUBECTL_READ = new Set(['get', 'describe', 'logs', 'top', 'version', 'api-resources', 'api-versions', 'explain', 'cluster-info', 'events']);
const KUBECTL_SUB: Record<string, string[]> = {
  auth: ['can-i', 'whoami'],
  config: ['view', 'get-contexts', 'current-context', 'get-clusters', 'get-users'],
  rollout: ['status', 'history'],
};
const EXEC_CMDS = new Set(['cat', 'ls', 'env', 'printenv', 'wget', 'nslookup', 'nc', 'getent', 'id']);
// kubectl flags that take a value (so the value is not mistaken for the verb).
const KUBECTL_VALUE_FLAGS = new Set(['-n', '--namespace', '--kubeconfig', '--context', '--as', '--as-group', '--cluster', '--user', '-s', '--server', '--token', '-l', '--selector', '-o', '--output', '-c', '--container', '--field-selector', '--sort-by', '--request-timeout', '--tail', '--since']);
const BAD_KUBECTL_FLAGS = /^--(raw|exec-|cache-dir|password|username|client-key|client-certificate)/;

function kubectlOk(args: string[]): boolean {
  const words: string[] = [];
  let dashdash = -1;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      dashdash = i;
      break;
    }
    if (BAD_KUBECTL_FLAGS.test(a)) return false;
    if (a.startsWith('-')) {
      if (KUBECTL_VALUE_FLAGS.has(a)) i++;
      continue;
    }
    words.push(a);
  }
  const verb = words[0];
  if (!verb) return false;
  if (verb === 'exec') {
    if (dashdash < 0) return false;
    const inner = args.slice(dashdash + 1);
    return inner.length > 0 && EXEC_CMDS.has(inner[0]) && !inner.some((a) => a.startsWith('-') && /^-(e|-exec)$/.test(a) && inner[0] === 'nc');
  }
  if (dashdash >= 0) return false;
  if (KUBECTL_READ.has(verb)) return true;
  const subs = KUBECTL_SUB[verb];
  return !!subs && subs.includes(words[1] ?? '');
}

const FILE_READ = new Set(['cat', 'ls', 'stat', 'grep', 'head', 'tail', 'wc', 'sha256sum', 'test', 'readlink']);

/** Is `command` (one line, as written in content) an allowed read-only check? Returns argv or null. */
export function allowedCheck(command: string): string[] | null {
  const argv = splitCommand(command);
  if (!argv || !argv.length || argv.some((a) => a.length > 400)) return null;
  const [cmd, ...rest] = argv;
  const first = rest.find((a) => !a.startsWith('-'));
  switch (cmd) {
    case 'kubectl':
      return kubectlOk(rest) ? argv : null;
    case 'helm':
      return ['list', 'ls', 'status', 'get', 'history'].includes(first ?? '') ? argv : null;
    case 'etcdctl':
      return ['endpoint', 'member', 'get', 'snapshot'].includes(first ?? '') && !rest.includes('save') && !rest.includes('restore') ? argv : null;
    case 'etcdutl':
      return first === 'snapshot' && rest.includes('status') ? argv : null;
    case 'crictl':
      return ['ps', 'pods', 'images', 'inspect', 'inspectp', 'logs'].includes(first ?? '') ? argv : null;
    case 'systemctl':
      return ['is-active', 'is-enabled', 'status', 'cat', 'show'].includes(first ?? '') ? argv : null;
    case 'sysctl':
      return rest.length >= 1 && rest.every((a) => /^[a-z0-9_.\-]+$/i.test(a) && a !== '-w' && a !== '--write') ? argv : null;
    case 'openssl':
      return rest[0] === 'x509' && rest.includes('-noout') && !rest.some((a) => /^-(out|signkey|req)$/.test(a)) ? argv : null;
    case 'kubeadm':
      return (rest[0] === 'certs' && rest[1] === 'check-expiration') || rest[0] === 'version' ? argv : null;
    case 'kubelet':
    case 'containerd':
      return rest.length === 1 && ['--version', '-v'].includes(rest[0]) ? argv : null;
    default:
      if (FILE_READ.has(cmd)) return rest.every((a) => !a.startsWith('--') || !/^--(output|delete|exec)/.test(a)) ? argv : null;
      return null;
  }
}

export const NODES = ['controlplane', 'worker'] as const;
export const NODE_CONTAINER: Record<string, string> = { controlplane: 'cka-control-plane', worker: 'cka-worker' };
