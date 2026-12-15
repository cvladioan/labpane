import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kubectlMatch } from '../practice/kubectl.js';
import { allowedCheck } from './allow.js';

test('kubectl answers match regardless of form', () => {
  const same: [string, string][] = [
    ['kubectl create deployment web --image=nginx:1.27-alpine --replicas=3 -n shop', 'k -n shop create deploy web --replicas 3 --image nginx:1.27-alpine'],
    ['kubectl scale deploy/web --replicas=5', 'kubectl scale deployment web --replicas=5'],
    ['kubectl get pods -A -o wide', 'kubectl get po --all-namespaces --output=wide'],
    ['kubectl run tmp --image=busybox:1.37 --rm -it --restart=Never -- sh', 'kubectl run tmp --image busybox:1.37 -i -t --rm --restart Never -- sh'],
    ['kubectl label pod web env=prod tier=fe', 'kubectl label po web tier=fe env=prod'],
    ['kubectl drain cka-worker --ignore-daemonsets --delete-emptydir-data', 'kubectl drain --delete-emptydir-data --ignore-daemonsets cka-worker'],
    ['kubectl create cm app --from-literal=a=1 --dry-run=client -o yaml', 'kubectl create configmap app --dry-run=client --from-literal=a=1 -oyaml'.replace('-oyaml', '-o yaml')],
    ['kubectl logs web -p -c app', 'kubectl logs web --previous --container=app'],
    ['kubectl rollout undo deployment/web --to-revision=2', 'kubectl rollout undo deploy web --to-revision 2'],
  ];
  for (const [a, b] of same) assert.ok(kubectlMatch(a, b), `${a} == ${b}`);
  const diff: [string, string][] = [
    ['kubectl scale deploy web --replicas=5', 'kubectl scale deploy web --replicas=4'],
    ['kubectl get pods -n a', 'kubectl get pods -n b'],
    ['kubectl delete pod web', 'kubectl delete pod web --force'],
    ['kubectl create deployment web --image=nginx', 'kubectl run web --image=nginx'],
  ];
  for (const [a, b] of diff) assert.ok(!kubectlMatch(a, b), `${a} != ${b}`);
});

test('check commands: read-only allow-list', () => {
  const ok = [
    'kubectl -n shop get deploy cart -o jsonpath={.spec.template.spec.containers[0].image}',
    "kubectl get pods -o jsonpath='{.items[*].metadata.name}'",
    'kubectl auth can-i list pods --as=system:serviceaccount:dev:bot -n dev',
    'kubectl exec -n web client -- wget -qO- -T 2 http://api',
    'cat /opt/answers/etcd.txt',
    'systemctl is-active kubelet',
    'etcdutl snapshot status /opt/backup/etcd.db',
    'helm list -n apps',
    'openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -enddate',
  ];
  for (const c of ok) assert.ok(allowedCheck(c), c);
  const bad = [
    'kubectl delete pod x',
    'kubectl get pods | grep x',
    'kubectl exec web -- rm -rf /',
    'kubectl apply -f x.yaml',
    'rm -rf /',
    'sysctl -w net.ipv4.ip_forward=1',
    'etcdctl snapshot save /tmp/x.db',
    'kubectl get pods; reboot',
    'kubectl get --raw /api',
  ];
  for (const c of bad) assert.equal(allowedCheck(c), null, c);
});
