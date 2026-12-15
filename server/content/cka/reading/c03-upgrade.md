### Version skew rules

Kubernetes components talk to each other over versioned APIs, so each one may lag or lead the others only by a limited amount. These limits decide **what order you upgrade in** and **how far you may jump**. The API server is the reference point:

| Component | Allowed versus kube-apiserver |
| --- | --- |
| kubelet | never newer, up to **three minors older** (v1.37 API server works with kubelets v1.34 to v1.37) |
| kubectl | within **one minor** either way (older or newer) |
| kube-controller-manager, kube-scheduler | never newer, normally at most one minor older |
| kube-proxy | same minor as the kubelet on its node: never newer than the API server, up to three minors older |
| other API servers in an HA control plane | at most one minor apart during an upgrade |

**Worked example.** The API server is v1.37.0, the nodes run kubelets v1.35.2 and v1.37.0, and a laptop has kubectl v1.38.1. Check each against the table: the v1.35 kubelet is two minors older, which is allowed; the v1.37 kubelet matches; kubectl v1.38 is one minor newer, which is allowed. Now someone proposes v1.37.0 to v1.39.0 in one go: refused, because you cannot skip v1.38. The path is v1.37.0, v1.38.x, v1.39.x.

Two consequences matter on the exam. First, a kubelet must never be upgraded before the API server it reports to. Second, you cannot skip minors: to go from v1.35 to v1.37 you upgrade to v1.36 first, then to v1.37. Patch releases (v1.37.0 to v1.37.4) may be taken directly. In `kubectl get nodes` the `VERSION` column is the **kubelet** version, not the API server's. The server version comes from `kubectl version`.

### The upgrade order

Every kubeadm upgrade, patch or minor, follows the same sequence:

1. Upgrade the **first control plane node**: kubeadm package, `kubeadm upgrade plan`, `kubeadm upgrade apply`, then kubelet and kubectl.
2. Upgrade **each additional control plane node**: kubeadm package, `kubeadm upgrade node`, then kubelet and kubectl.
3. Upgrade the **worker nodes**, one at a time (or a few at a time if capacity allows): drain, kubeadm package, `kubeadm upgrade node`, kubelet, uncordon.

```text
  cp1 (first)        cp2, cp3 (others)        worker1 ... workerN
  plan + apply   ->  upgrade node         ->  drain, upgrade node,
  kubelet            kubelet                  kubelet, uncordon
  API server v+1     never ahead of cp1       one node at a time
```

Control plane first because the kubelets may be older than the API server but never newer. Workers one at a time because draining a node moves its Pods elsewhere, and you want spare capacity for them.

Each Kubernetes minor has its **own package repository** at `pkgs.k8s.io`. The repository file `/etc/apt/sources.list.d/kubernetes.list` holds one line with the minor in the path, for example `.../core:/stable:/v1.37/deb/`. To move to the next minor you edit that line first, then `apt-get update`. kubeadm, kubelet and kubectl are normally **held** with `apt-mark hold` so a stray `apt upgrade` cannot move them; you unhold, install an exact version, and hold again.

### Upgrading the first control plane

Replace `1.37.4-1.1` with the package version `apt-cache madison kubeadm` shows for the target.

Before touching anything, take an etcd snapshot (the etcd lesson shows how). An upgrade rewrites the control plane manifests, and a snapshot is the way back if it goes wrong.

```bash
 # step 1: kubeadm first, at the target version
apt-mark unhold kubeadm
apt-get update && apt-get install -y kubeadm='1.37.4-1.1'
apt-mark hold kubeadm
kubeadm version -o short

 # step 2: see what is possible, then do it
kubeadm upgrade plan
kubeadm upgrade diff v1.37.4               # shows manifest changes, applies nothing
kubeadm upgrade apply v1.37.4

 # step 3: kubelet and kubectl
kubectl drain cp1 --ignore-daemonsets      # from a machine with kubectl access
apt-mark unhold kubelet kubectl
apt-get install -y kubelet='1.37.4-1.1' kubectl='1.37.4-1.1'
apt-mark hold kubelet kubectl
systemctl daemon-reload
systemctl restart kubelet
kubectl uncordon cp1
```

`kubeadm upgrade plan` checks the cluster, lists the versions you can reach and prints the exact `kubeadm upgrade apply` command. `apply` rewrites the static Pod manifests for the API server, controller-manager, scheduler and etcd (the kubelet restarts them), refreshes the kube-proxy and CoreDNS add-ons, and renews the certificates that kubeadm manages. It runs **only on the first control plane node**. Useful variants: `kubeadm upgrade apply v1.37.4 --dry-run` prints what would change without writing anything, and `--etcd-upgrade=false` leaves the etcd static Pod alone, which tasks sometimes demand ("do not upgrade etcd"). Afterwards `kubeadm certs check-expiration` shows the renewed certificate dates. The API server blinks while its Pod is replaced, so wait a moment before the next `kubectl` call.

Until you restart the kubelet, `kubectl get nodes` still shows the **old** version for that node, even though the control plane Pods already run the new one.

### Upgrading other control planes and workers

On every other node the kubeadm step is different: it does not plan or apply, it only brings that node's local configuration (static Pod manifests on a control plane node, kubelet configuration on a worker) up to the version the first control plane already declared.

```bash
 # on a worker (after: kubectl drain worker1 --ignore-daemonsets --delete-emptydir-data)
apt-mark unhold kubeadm && apt-get update && apt-get install -y kubeadm='1.37.4-1.1' && apt-mark hold kubeadm
kubeadm upgrade node
apt-mark unhold kubelet kubectl && apt-get install -y kubelet='1.37.4-1.1' kubectl='1.37.4-1.1' && apt-mark hold kubelet kubectl
systemctl daemon-reload && systemctl restart kubelet
 # from the control plane:
kubectl uncordon worker1
```

You run `kubectl` for drain and uncordon from wherever you have admin access (usually the control plane); the other commands run on the node being upgraded, over `ssh`. Check the result with `kubectl get nodes`: the node must be `Ready`, show the new `VERSION`, and no longer say `SchedulingDisabled`.

### Cordon, drain and uncordon

**Cordon** marks a node unschedulable (`spec.unschedulable: true`, shown as `SchedulingDisabled`, and the node gets the taint `node.kubernetes.io/unschedulable:NoSchedule`). Running Pods stay. **Drain** cordons the node and then **evicts** every Pod it can, so controllers recreate them on other nodes. **Uncordon** makes the node schedulable again; nothing moves back by itself.

```bash
k cordon node01
k drain node01 --ignore-daemonsets --delete-emptydir-data
k get pods -A -o wide --field-selector spec.nodeName=node01
k uncordon node01
```

Drain refuses to continue when it meets something it would damage, and each refusal has a flag:

| Refusal | Flag |
| --- | --- |
| DaemonSet-managed Pods (they would come straight back) | `--ignore-daemonsets` |
| Pods with `emptyDir` data (lost on eviction) | `--delete-emptydir-data` |
| Pods with no controller (nothing recreates them) | `--force` |

Static (mirror) Pods are always skipped. Useful extras: `--timeout=60s` stops waiting, `--pod-selector=app=batch` evicts only matching Pods, `--disable-eviction` deletes instead of evicting (see the next section). On a cluster whose only other node is the tainted control plane, evicted Pods have nowhere to go and sit in `Pending` until you uncordon; that is expected in a small lab.

**Worked example.** Drain `worker1`, which runs a Deployment Pod, a DaemonSet Pod and a bare Pod `scratch` with an `emptyDir`. A plain `k drain worker1` stops with an error naming the DaemonSet. Add `--ignore-daemonsets` and it stops again, now on `scratch`: it has no controller and holds emptyDir data. Only `--ignore-daemonsets --delete-emptydir-data --force` goes through, and `scratch` is gone for good, which is why `--force` is a decision, not a habit.

### PodDisruptionBudgets and stuck drains

A **PodDisruptionBudget** (PDB) limits voluntary disruptions of a set of Pods chosen by a label selector. It sets either `minAvailable` or `maxUnavailable` (not both), as a number or a percentage. Drain uses the **eviction API**, which checks the PDB before each eviction.

```yaml
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: web-pdb
  namespace: shop
spec:
  minAvailable: 2
  selector:
    matchLabels:
      app: web
```

```bash
k create pdb web-pdb --selector=app=web --min-available=2 -n shop
k get pdb -n shop
```

```text
NAME      MIN AVAILABLE   MAX UNAVAILABLE   ALLOWED DISRUPTIONS   AGE
web-pdb   2               N/A               0                     5m
```

`ALLOWED DISRUPTIONS` 0 means no Pod of that set may be evicted right now. With 2 replicas and `minAvailable: 2` a drain prints `Cannot evict pod as it would violate the pod's disruption budget` and retries every five seconds, forever unless you pass `--timeout`. The fix is on the budget or the workload: add replicas, relax `minAvailable`, or lower the budget for the maintenance window. `--disable-eviction` bypasses the budget by deleting Pods, so use it only when the task allows it. A PDB only affects voluntary disruptions such as drains; it does not stop crashes or node failures.

**Worked example.** `web` has 3 replicas and a PDB `minAvailable: 3`. `ALLOWED DISRUPTIONS` is 0, so the drain loops. Changing the budget to `minAvailable: 2` gives `ALLOWED DISRUPTIONS` 1: one Pod at a time is evicted, and the drain finishes once the replacement is Ready elsewhere.

### Exam traps

- Skipping a minor version, or installing a kubelet newer than the API server.
- Running `kubeadm upgrade apply` on a second control plane or a worker. Those use `kubeadm upgrade node`.
- Installing kubelet and forgetting `systemctl daemon-reload` and `systemctl restart kubelet`: the node keeps reporting the old version.
- Forgetting `apt-mark unhold` (the install is refused) or the repo minor edit (the new version is not found).
- Starting an upgrade without an etcd snapshot, or upgrading etcd when the task says not to (`--etcd-upgrade=false`).
- Upgrading the kubeadm package to a different version from the one you pass to `apply`.
- Forgetting to `uncordon`: the node is `Ready,SchedulingDisabled` and nothing new lands there.
- Reading the `VERSION` column as the cluster version; it is the kubelet version.
- A drain that hangs: read the last lines. A PDB with `ALLOWED DISRUPTIONS` 0 and a missing flag look different.

### Do it fast

Order of work for a "upgrade node X" task: read the task for the target version and what to leave alone, snapshot etcd if it is a control plane, then follow the section above in order and finish with `k get nodes`.


```bash
k get nodes ; k version
k cordon NODE ; k uncordon NODE
k drain NODE --ignore-daemonsets --delete-emptydir-data --timeout=120s
k create pdb NAME --selector=app=X --min-available=1 -n NS
apt-cache madison kubeadm
kubeadm upgrade plan ; kubeadm upgrade apply vX.Y.Z    # first control plane only
kubeadm upgrade node                                   # every other node
systemctl daemon-reload && systemctl restart kubelet
```

Search the docs for "Upgrading kubeadm clusters" and "Safely Drain a Node"; both contain the full command lists to copy from.

The Labpane lab has no package repository and no registry for v1.37.4 control plane images, so a real `kubeadm upgrade apply` would leave the API server without images. Instead you copy the binaries from `/opt/upgrade/v1.37.4/` over the installed ones (`install -m 0755 SRC DEST` replaces a running binary safely) in place of the apt step. On the control plane you practice the safe half: the new kubeadm, then `kubeadm upgrade plan`. On the worker you do the whole node procedure: drain, `kubeadm upgrade node`, kubelet binary, restart, uncordon. The binaries stay replaced after the task; the cluster rebuild button resets them.
