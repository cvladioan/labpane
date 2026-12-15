### ReplicaSets and choosing a controller

Every self-healing primitive answers one question: what should the cluster do when a Pod ends? The answer depends on the workload.

- **ReplicaSet**: keep N identical Pods running, forever. You almost never create one yourself, because a Deployment owns ReplicaSets and adds rollouts on top.
- **DaemonSet**: keep exactly one Pod on every (matching) node. Node agents, log shippers, CNI and kube-proxy.
- **StatefulSet**: keep N Pods that each have a stable identity and their own storage. Databases, queues, anything clustered.
- **Job**: run Pods until a set number have finished successfully, then stop.
- **CronJob**: create a Job on a schedule.

The test: does the Pod run forever or finish? Does it need one per node? Does each replica need its own name and disk? Forever, interchangeable: Deployment. Forever, one per node: DaemonSet. Forever, with identity: StatefulSet. Finishes: Job, or CronJob when it repeats.

A ReplicaSet is defined by a `selector` and a Pod template. It counts Pods whose labels match the selector, whoever created them, and creates or deletes Pods to reach `replicas`. Two consequences: a loose Pod with matching labels gets **adopted** (and may be deleted when the count is too high), and changing a Pod's label so it no longer matches releases it, after which the ReplicaSet starts a replacement. That is a standard way to pull a sick Pod out for debugging. The selector is immutable and must match the template labels.

```bash
k get rs -n shop
k scale rs web-7c9d --replicas=4 -n shop
k label pod web-7c9d-x2k4q app- -n shop    # release the Pod, a replacement appears
```

There is no `kubectl create rs`; write the manifest from the docs, or generate a Deployment with `--dry-run=client -o yaml` and change `kind: Deployment` to `kind: ReplicaSet` (drop `strategy`). Deleting an owned Pod just gets it recreated; delete the owner instead.

### DaemonSets

A DaemonSet has no `replicas`. The controller puts one Pod on each eligible node and adds or removes Pods as nodes join or leave. Eligible means: matches `nodeSelector`/affinity in the template, and the Pod tolerates the node's taints.

DaemonSet Pods automatically tolerate the taints that nodes get when unhealthy (`not-ready`, `unreachable`, `disk-pressure`, `memory-pressure`, `pid-pressure`, `unschedulable`, `network-unavailable`), so agents keep running on troubled nodes. They do **not** tolerate the control plane taint. To run on control plane nodes you add the toleration yourself.

```yaml
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: agent
  namespace: ops
spec:
  selector:
    matchLabels:
      app: agent
  updateStrategy:
    type: RollingUpdate
    rollingUpdate:
      maxUnavailable: 1
  template:
    metadata:
      labels:
        app: agent
    spec:
      tolerations:
      - key: node-role.kubernetes.io/control-plane
        operator: Exists
        effect: NoSchedule
      containers:
      - name: agent
        image: busybox:1.37
        command: ["sh", "-c", "while true; do sleep 3600; done"]
```

`updateStrategy` is `RollingUpdate` (default; `maxUnavailable` defaults to 1, `maxSurge` is optional) or `OnDelete`, where a node only gets the new Pod after you delete the old one. Watch with `k rollout status ds/agent -n ops`. In `k get ds` the columns `DESIRED`, `CURRENT`, `READY`, `UP-TO-DATE`, `AVAILABLE` and `NODE SELECTOR` tell you whether every node is covered.

### StatefulSets

A StatefulSet gives each Pod a sticky identity: the name is `<set>-<ordinal>` (`db-0`, `db-1`), and it stays the same across restarts and reschedules. Three pieces work together.

- A **headless Service** (`clusterIP: None`) named in `spec.serviceName` gives each Pod a DNS name: `db-0.dbsvc.shop.svc.cluster.local`. The Service must exist; the StatefulSet does not create it.
- **`volumeClaimTemplates`** create one PVC per Pod, named `<template>-<set>-<ordinal>` (for example `data-db-0`). When `db-0` is recreated it reattaches to `data-db-0`.
- **Ordered start**: with the default `podManagementPolicy: OrderedReady`, Pod `n` is created only after Pod `n-1` is Running and Ready, and scale-down goes from the highest ordinal down. `Parallel` removes the ordering.

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: db
  namespace: shop
spec:
  serviceName: dbsvc
  replicas: 3
  selector:
    matchLabels:
      app: db
  template:
    metadata:
      labels:
        app: db
    spec:
      containers:
      - name: redis
        image: redis:7-alpine
        volumeMounts:
        - name: data
          mountPath: /data
  volumeClaimTemplates:
  - metadata:
      name: data
    spec:
      accessModes: ["ReadWriteOnce"]
      resources:
        requests:
          storage: 100Mi
```

PVCs are **kept** when you scale down or delete the StatefulSet, unless `persistentVolumeClaimRetentionPolicy` (`whenDeleted`, `whenScaled`: `Retain` or `Delete`) says otherwise. Updates use `RollingUpdate` in reverse ordinal order; `rollingUpdate.partition: 2` updates only ordinals 2 and higher, which allows a canary. `OnDelete` is the manual variant. Without a ReplicaSet in between, Pods are owned directly by the StatefulSet.

### Jobs and CronJobs

A Job runs Pods to completion. Its Pod template must use `restartPolicy: Never` or `OnFailure` (never the default `Always`).

| Field | Meaning | Default |
|---|---|---|
| `completions` | successful Pods needed | 1 |
| `parallelism` | Pods running at once | 1 |
| `backoffLimit` | retries before the Job fails | 6 |
| `activeDeadlineSeconds` | wall-clock limit for the whole Job | none |
| `ttlSecondsAfterFinished` | delete the finished Job (and its Pods) after this long | never |

Also on the exam: with `completionMode: Indexed` each Pod receives a number from 0 to `completions` minus 1, available as the `JOB_COMPLETION_INDEX` environment variable, which lets parallel Pods split a workload. Combined with `restartPolicy: Never`, `backoffLimitPerIndex` retries each index separately and `maxFailedIndexes` caps how many indexes may fail before the Job gives up.

When the limit or deadline is hit the Job gets condition `Failed` with reason `BackoffLimitExceeded` or `DeadlineExceeded`, and its running Pods are terminated. `podFailurePolicy` (needs `restartPolicy: Never`) lets rules react to exit codes or Pod conditions: `FailJob` stops at once, `Ignore` does not count the failure against `backoffLimit`, `Count` counts it normally.

```bash
k create job report --image=busybox:1.37 -n batch -- sh -c 'echo done'
k create job report-now --from=cronjob/nightly -n batch
k get job -n batch        # COMPLETIONS 1/1 means finished
k logs job/report -n batch
```

A CronJob stamps out Jobs from a template on a five-field `schedule`. Key fields: `concurrencyPolicy` (`Allow` default, `Forbid` skips a run while the last is active, `Replace` kills the old run), `suspend: true` (no new Jobs; running ones continue), `successfulJobsHistoryLimit` (default 3), `failedJobsHistoryLimit` (default 1), `startingDeadlineSeconds` (how late a run may start) and `timeZone` such as `Europe/Berlin`. Without `timeZone` the schedule uses the time zone of the kube-controller-manager, usually UTC.

```bash
k create cronjob nightly --image=busybox:1.37 --schedule='*/5 * * * *' -n batch -- sh -c 'date'
k patch cronjob nightly -n batch -p '{"spec":{"suspend":true}}'
```

### Probes

The kubelet runs three kinds of probe against each container, and each reacts differently.

- **liveness**: failing means the container is **restarted** (subject to `restartPolicy`).
- **readiness**: failing means the Pod is marked not Ready and removed from Service endpoints. Nothing is restarted. It runs for the container's whole life.
- **startup**: runs first; liveness and readiness are held off until it succeeds. If it never succeeds within `failureThreshold` x `periodSeconds`, the container is killed. Use it for slow starters instead of a huge `initialDelaySeconds`.

Each probe uses exactly one handler: `httpGet` (success is status 200 to 399), `tcpSocket` (the connection opens), `exec` (the command exits 0) or `grpc` (needs `port`, optional `service`; gRPC health checking protocol).

```yaml
containers:
- name: web
  image: nginx:1.27-alpine
  startupProbe:
    httpGet: {path: /, port: 80}
    periodSeconds: 2
    failureThreshold: 30
  livenessProbe:
    httpGet: {path: /, port: 80}
    periodSeconds: 10
  readinessProbe:
    exec:
      command: ["cat", "/tmp/ready"]
    periodSeconds: 5
    failureThreshold: 3
```

Tunables: `initialDelaySeconds` (0), `periodSeconds` (10), `timeoutSeconds` (1), `successThreshold` (1; must be 1 for liveness and startup), `failureThreshold` (3). Failures show in `k describe pod` events as `Warning Unhealthy` ("Liveness probe failed: ...", "Readiness probe failed: ..."), followed by `Killing` for liveness. A failing readiness probe shows as `READY 0/1` with `STATUS Running` and zero restarts.

### restartPolicy and backoff

`spec.restartPolicy` is per Pod and applies to all its containers: `Always` (default; Deployments, ReplicaSets, DaemonSets and StatefulSets require it), `OnFailure` and `Never`. The kubelet restarts a container in place, on the same node. Repeated crashes are delayed exponentially, 10s, 20s, 40s and so on up to 5 minutes, and the status shows `CrashLoopBackOff` between attempts. The delay resets after the container runs cleanly for 10 minutes. Also on the exam: an init container that sets `restartPolicy: Always` becomes a native sidecar. It starts before the app containers like any init container, but it is not waited for to exit; it keeps running beside them for the life of the Pod and is stopped after them, so a Job with a sidecar can still finish. In a Job, `backoffLimit` counts failed Pods and has a similar growing delay between retries.

### PodDisruptionBudgets

A PodDisruptionBudget (PDB) limits **voluntary** disruptions: `kubectl drain` and anything else using the eviction API. It does not stop node crashes, `kubectl delete pod`, or rollouts. Set one of `minAvailable` or `maxUnavailable` (a number or percentage; never both) and a `selector` for the Pods.

```bash
k create pdb web-pdb --selector=app=web --min-available=2 -n shop
k get pdb -n shop
```

```text
NAME      MIN AVAILABLE   MAX UNAVAILABLE   ALLOWED DISRUPTIONS   AGE
web-pdb   2               N/A               1                     8s
```

`ALLOWED DISRUPTIONS` is the number to watch: at 0, evictions are refused. `kubectl drain` then prints `Cannot evict pod as it would violate the pod's disruption budget` and keeps retrying, so the drain appears to hang. Percentages are rounded up. A one-replica workload with `minAvailable: 1` can never be drained. Unready Pods do not count as available; `unhealthyPodEvictionPolicy: AlwaysAllow` lets them be evicted regardless of the budget.

```yaml
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: web-pdb
  namespace: shop
spec:
  maxUnavailable: 1
  selector:
    matchLabels:
      app: web
```

### Exam traps

- A Job or CronJob template with `restartPolicy: Always` (or missing) is rejected. Use `Never` or `OnFailure`.
- A DaemonSet will not land on the control plane node without a toleration, so "DESIRED 1" on a two-node cluster is normal.
- A StatefulSet whose `serviceName` Service is missing or not headless still creates Pods, but they get no per-Pod DNS names.
- Deleting a StatefulSet leaves its PVCs behind. Delete them yourself when asked for a clean slate.
- A readiness failure never restarts anything; a liveness failure does. A liveness probe that checks a dependency can cause restart storms.
- Probe `port` and `path` must match what the app really serves. A wrong liveness path causes endless restarts; a wrong readiness path causes `0/1 Running`.
- `suspend: true` does not stop Jobs already running.
- A PDB with `maxUnavailable: 0` or `minAvailable` equal to the replica count blocks every drain.
- A PDB does not apply to rollouts or direct deletes.

### Do it fast

```bash
k create job NAME --image=busybox:1.37 -- sh -c 'echo hi'
k create cronjob NAME --image=busybox:1.37 --schedule='0 3 * * *' -- date
k create pdb NAME --selector=app=x --min-available=1
k create deploy NAME --image=IMG --dry-run=client -o yaml     # base for a DaemonSet
k explain statefulset.spec.persistentVolumeClaimRetentionPolicy
k describe pod POD | grep -A8 Events
k drain NODE --ignore-daemonsets --delete-emptydir-data
k uncordon NODE
```

Docs to search: "DaemonSet", "StatefulSet basics", "Jobs", "CronJob", "Configure Liveness, Readiness and Startup Probes", "Specifying a Disruption Budget".
