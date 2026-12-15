### How the scheduler picks a node

The kube-scheduler watches for Pods whose `spec.nodeName` is empty. For each one it runs two phases. **Filtering** throws out every node that cannot run the Pod: not enough free CPU or memory (measured against the *requests* of the Pods already placed, never against live usage or limits), a taint the Pod does not tolerate, a `nodeSelector` or affinity rule that does not match, a required anti-affinity conflict. **Scoring** then ranks the survivors (spreading, preferred affinity, image locality and more) and the best node wins. The scheduler records the choice by binding the Pod to the node, and the kubelet there starts the containers.

If filtering leaves nothing, the Pod stays `Pending` and the scheduler writes a `FailedScheduling` event; it retries whenever the cluster changes (a label added, a taint removed, a Pod deleted). Placement is a decision taken once. Nothing here moves a Pod that is already running, which is why every rule below carries the words `IgnoredDuringExecution` or is a taint effect you choose deliberately.

Two related fields. `spec.nodeName` set by hand skips the scheduler entirely (and with it the filters), so it is a debugging trick, not a placement tool. `spec.schedulerName` defaults to `default-scheduler`; a Pod that names another scheduler is ignored by the default one, and if that scheduler does not exist the Pod sits in `Pending` with no events at all. Extra schedulers are just more scheduler processes (or more profiles in one process), configured with a `KubeSchedulerConfiguration` file; see the section on a second scheduler below.

### Node labels, nodeName and nodeSelector

Everything in the scheduler is driven by labels. Nodes carry built-in ones: `kubernetes.io/hostname` (equal to the node name), `kubernetes.io/os`, `kubernetes.io/arch`, and on the control plane `node-role.kubernetes.io/control-plane` with an empty value. Clouds add `topology.kubernetes.io/zone` and `region`; a kind cluster has no zones.

```bash
k get nodes --show-labels
k label node cka-worker labpane/disk=ssd          # add; --overwrite to change
k label node cka-worker labpane/disk-              # trailing dash removes it
k get nodes -l labpane/disk=ssd
```

`nodeSelector` is the simplest constraint: a map of labels the node must have, all of them (AND):

```yaml
spec:
  nodeSelector:
    labpane/disk: ssd
  containers:
  - name: app
    image: nginx:1.27-alpine
```

A selector that matches no node leaves the Pod `Pending` forever. Adding the label afterwards is enough: the scheduler notices and places the Pod.

### Node affinity

Node affinity is the expressive version of `nodeSelector`. There are two kinds: a hard rule (`requiredDuringSchedulingIgnoredDuringExecution`) and a soft preference with a weight 1 to 100 (`preferredDuringSchedulingIgnoredDuringExecution`).

```yaml
spec:
  affinity:
    nodeAffinity:
      requiredDuringSchedulingIgnoredDuringExecution:
        nodeSelectorTerms:
        - matchExpressions:
          - key: labpane/disk
            operator: In
            values: ["ssd", "nvme"]
          - key: labpane/maintenance
            operator: DoesNotExist
      preferredDuringSchedulingIgnoredDuringExecution:
      - weight: 50
        preference:
          matchExpressions:
          - key: kubernetes.io/hostname
            operator: In
            values: ["cka-worker"]
```

Operators: `In`, `NotIn`, `Exists`, `DoesNotExist`, `Gt`, `Lt` (the last two take one integer as a string). The logic is easy to get backwards: several `nodeSelectorTerms` are **ORed**, but the `matchExpressions` inside one term are **ANDed**. If you set both `nodeSelector` and node affinity, the node must satisfy both. `NotIn` and `DoesNotExist` are how you say "anywhere except". `IgnoredDuringExecution` means that removing a label later does not evict a running Pod.

### Taints and tolerations

Labels attract; **taints repel**. A taint sits on a node as `key=value:effect` and keeps out every Pod that does not tolerate it.

```bash
k taint node cka-worker dedicated=gpu:NoSchedule     # add
k taint node cka-worker dedicated=gpu:NoSchedule-    # remove (same text plus a dash)
k taint node cka-worker dedicated-                   # remove every taint with that key
k describe node cka-worker | grep -A2 Taints
```

Effects: `NoSchedule` (new Pods are refused, running ones stay), `PreferNoSchedule` (the scheduler tries to avoid the node, no promise), `NoExecute` (new Pods are refused **and** running Pods without a toleration are evicted).

```yaml
spec:
  tolerations:
  - key: dedicated
    operator: Equal          # default; needs value to match
    value: gpu
    effect: NoSchedule
  - key: node-role.kubernetes.io/control-plane
    operator: Exists         # any value
    effect: NoSchedule
  - key: maintenance
    operator: Exists
    effect: NoExecute
    tolerationSeconds: 300   # NoExecute only: leave after 300 s
```

An empty `key` with `operator: Exists` tolerates everything; an empty `effect` matches every effect of that key. A toleration only **permits**; it does not attract. A Pod that tolerates the taint on node A may still run on B, so to dedicate a node you pair the taint with a label plus `nodeSelector` or affinity. kubeadm taints the control plane with `node-role.kubernetes.io/control-plane:NoSchedule`, which is why ordinary Pods land only on workers. `kubectl cordon` adds `node.kubernetes.io/unschedulable:NoSchedule`, and the node controller adds `node.kubernetes.io/not-ready` and `unreachable` with `NoExecute`; every Pod automatically tolerates those two for 300 seconds, which is why Pods linger for five minutes on a dead node.

### Pod affinity, anti-affinity and spread

Pod (anti-)affinity places a Pod relative to *other Pods*. The `labelSelector` picks the reference Pods and `topologyKey` defines "together": a node label whose equal values form one group. With `kubernetes.io/hostname` each node is its own group; with a zone label, each zone is.

```yaml
spec:
  affinity:
    podAntiAffinity:
      requiredDuringSchedulingIgnoredDuringExecution:
      - labelSelector:
          matchLabels:
            app: api
        topologyKey: kubernetes.io/hostname
```

This says: never place me on a node that already runs an `app=api` Pod. `podAffinity` is the opposite (be next to). Both have required and preferred forms (preferred wraps the term: `weight` plus `podAffinityTerm`). Selectors match Pods in the Pod's own namespace unless you set `namespaces` or `namespaceSelector`. Required anti-affinity with more replicas than domains leaves the surplus Pending, which on a two-node cluster means at most two Pods.

When you want "even" rather than "never together", use **topology spread constraints**:

```yaml
spec:
  topologySpreadConstraints:
  - maxSkew: 1
    topologyKey: kubernetes.io/hostname
    whenUnsatisfiable: DoNotSchedule      # or ScheduleAnyway
    labelSelector:
      matchLabels:
        app: api
```

Skew is the Pod count of a domain minus the count of the emptiest domain. `maxSkew: 1` allows a difference of one. `DoNotSchedule` is a hard rule, `ScheduleAnyway` only a preference. Careful on this cluster: by default (`nodeTaintsPolicy: Ignore`) a tainted node still counts as a domain, so the empty, tainted control plane keeps the minimum at zero and a Pod that cannot use it is capped by the skew. Tolerating the taint, or setting `nodeTaintsPolicy: Honor`, fixes that. Three more constraint fields are worth knowing: `minDomains` (when fewer domains exist than this number, the minimum count is treated as zero, which caps every domain at `maxSkew` Pods), `matchLabelKeys` (add the Pod's own values for those label keys, such as `pod-template-hash`, to the selector so each rollout is spread on its own) and `nodeAffinityPolicy` (whether nodes excluded by the Pod's node affinity still count as domains).

### PriorityClass and preemption

A PriorityClass is a cluster-scoped name for an integer. Pods reference it with `priorityClassName`; the admission controller copies the number into `spec.priority`. Higher means more important in the queue, and a Pod that fits nowhere can **preempt** lower-priority Pods: the scheduler picks a node, evicts enough victims there, and records `status.nominatedNodeName` while they terminate. Preemption is not instant, and the victims get their grace period.

```yaml
apiVersion: scheduling.k8s.io/v1
kind: PriorityClass
metadata:
  name: launch-critical
value: 900000
globalDefault: false
preemptionPolicy: PreemptLowerPriority   # or Never
description: Customer-facing launches
```

```bash
k create priorityclass launch-critical --value=900000 --description="Customer-facing launches"
k create priorityclass polite --value=1000 --preemption-policy=Never
```

User values go up to 1,000,000,000; the built-in `system-cluster-critical` and `system-node-critical` sit above that and are for system components. At most one class may have `globalDefault: true`, and it only affects Pods created afterwards; with none, the default priority is 0. The `value` of an existing class cannot be edited. `preemptionPolicy: Never` keeps the queue advantage but never evicts anyone.

### Reading FailedScheduling events

`k describe pod NAME` ends with the scheduler's reason. Learn to read the counts: they add up to the node count.

```
Warning  FailedScheduling  default-scheduler  0/2 nodes are available: 1 node(s) didn't match Pod's node affinity/selector,
1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: }. preemption: 0/2 nodes are available: 2 Preemption is not helpful for scheduling.
```

Phrases: `Insufficient cpu` / `Insufficient memory` (requests too big), `had untolerated taint {key: value}`, `didn't match Pod's node affinity/selector`, `didn't match pod anti-affinity rules`, `didn't match pod affinity rules`, `didn't match pod topology spread constraints`, `were unschedulable` (cordoned). The line after `preemption:` says whether evicting someone would help. `k get events -n NS --field-selector reason=FailedScheduling` lists them.

### A second scheduler and scheduler profiles

One kube-scheduler process can behave as several schedulers. Its `KubeSchedulerConfiguration` file has a `profiles` list, and every profile has its own `schedulerName` and its own plugin settings (say one profile that packs Pods tightly and another that spreads them). A Pod picks a profile with `spec.schedulerName`; without the field it gets `default-scheduler`. A "second scheduler" is therefore either one more profile in the same file or a separate scheduler process with another name.

A separate process is an ordinary workload. You need a ConfigMap holding the configuration, a ServiceAccount, a Deployment that runs `kube-scheduler --config=/path` with the same image as the control plane's static Pod, and RBAC: bind the ServiceAccount to the ClusterRole `system:kube-scheduler` (and `system:volume-scheduler` if volumes are involved). With a single replica switch leader election off.

```yaml
apiVersion: kubescheduler.config.k8s.io/v1
kind: KubeSchedulerConfiguration
leaderElection:
  leaderElect: false
profiles:
- schedulerName: lab-sched
```

Check the result in `kubectl describe pod`: the `Scheduled` event shows the scheduler's name in the `From` column. Two failures look alike. A Pod that names a scheduler which does not exist stays `Pending` with no events at all. A scheduler that is running but lacks RBAC does the same, and its logs say `forbidden`. Pods that name the default scheduler are never touched by the second one, so a broken extra scheduler harms only the Pods that chose it.

### Exam traps

- A toleration does not pull a Pod to a node; it only removes a barrier.
- `NoExecute` evicts running Pods at once; `NoSchedule` does not.
- Affinity terms OR, expressions AND; `nodeSelector` plus affinity means both.
- `matchLabels` in a Pod affinity selects other Pods' labels, not node labels, and the `topologyKey` must be a node label.
- Required anti-affinity with more replicas than nodes leaves Pods Pending forever; use `preferred`.
- `schedulerName` and `nodeName` cannot be changed on an existing Pod; delete and recreate it.
- A running second scheduler that gets no Pod usually lacks the `system:kube-scheduler` binding; read its logs.
- A label change on a node never moves running Pods.
- A tainted control plane still counts as a spread domain unless you tolerate it or use `nodeTaintsPolicy: Honor`.

### Do it fast

```bash
k label node NODE labpane/key=val
k taint node NODE key=val:NoSchedule        # add `-` at the end to remove; --overwrite changes a value
k cordon NODE; k uncordon NODE               # stop or resume new Pods; drain also evicts
k explain pod.spec.affinity --recursive      # field names without leaving the terminal
k create priorityclass NAME --value=N [--global-default] [--preemption-policy=Never]
k run web --image=nginx:1.27-alpine --dry-run=client -o yaml > p.yaml   # then add the scheduling fields
k describe pod NAME | tail -15
k get pod -o wide                              # shows NODE and NOMINATED NODE
```

Search the docs for "Assigning Pods to Nodes", "Taints and Tolerations", "Pod Topology Spread Constraints" and "Pod Priority and Preemption"; the YAML examples there are the quickest source of the field names.
