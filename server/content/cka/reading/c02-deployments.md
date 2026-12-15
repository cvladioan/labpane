### What a Deployment really is

A Deployment is a controller that keeps a stateless application at a declared shape: this image, this many replicas, this update policy. It does not run Pods itself. It owns **ReplicaSets**, and each ReplicaSet owns Pods. The chain is Deployment, then ReplicaSet, then Pod, and you will read it back in the names: Pod `web-5d8f7b9c6-x2k4q` belongs to ReplicaSet `web-5d8f7b9c6`, which belongs to Deployment `web`. The middle part of the name is the `pod-template-hash` label, a hash of the Pod template. The ReplicaSet selector includes that label, which is how two ReplicaSets of the same Deployment never fight over the same Pods.

The key rule: **only a change to `.spec.template` creates a new ReplicaSet**, and therefore a new rollout and a new revision. Changing the image, an env var, a label inside the template or a probe does. Changing `replicas`, the strategy or `revisionHistoryLimit` does not: scaling just resizes the current ReplicaSet.

`.spec.selector` must match the labels in `.spec.template.metadata.labels`, and in `apps/v1` the selector cannot be changed after creation. A Deployment whose selector does not match its own template is rejected by the API.

### Creating and scaling

On the exam you rarely write a Deployment from scratch. You generate it, then adjust it.

```bash
k create deployment web --image=nginx:1.27-alpine --replicas=3 --port=80
k create deployment web --image=nginx:1.27-alpine --dry-run=client -o yaml > web.yaml
k scale deployment web --replicas=5
k get deploy,rs,po -l app=web
```

`create deployment` names the container after the image (`nginx` for `nginx:1.27-alpine`) and labels everything `app=<name>`. You need that container name later for `set image`. The columns of `k get deploy` are `READY`, `UP-TO-DATE` and `AVAILABLE`: UP-TO-DATE counts Pods running the newest template, AVAILABLE counts Pods that are ready (and past `minReadySeconds`).

A minimal manifest:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: shop
spec:
  replicas: 3
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
```

`k scale` and editing `replicas` are equivalent. Scaling to 0 is legal and keeps the Deployment and its history; it just leaves no Pods.

### Rolling updates

The default strategy is `RollingUpdate`. When the template changes, the controller creates a new ReplicaSet and shifts Pods over gradually: it scales the new one up and the old one down in steps, never dropping below the availability floor and never exceeding the surge ceiling. A Pod counts as available only once it is Ready, so a **readiness probe** is what makes a rollout safe: without one, a container that starts and immediately serves errors counts as healthy.

The usual ways to trigger one:

```bash
k set image deploy/web nginx=nginx:1.28-alpine
k set env deploy/web LOG_LEVEL=debug
k patch deploy web -p '{"spec":{"template":{"metadata":{"labels":{"tier":"front"}}}}}'
k rollout status deploy/web --timeout=90s
```

`set image` takes `CONTAINER=IMAGE`; `*=IMAGE` targets every container. Watch with `rollout status`: it prints progress lines, ends with `deployment "web" successfully rolled out`, and its exit code is non-zero if the rollout fails or times out, which makes it usable in scripts.

`minReadySeconds` makes a new Pod wait that long after becoming Ready before it counts as available, which slows a rollout and catches Pods that crash soon after starting.

The other strategy is `Recreate`: all old Pods are killed, then new ones start. There is downtime, so it is for apps that cannot run two versions together. When `type: Recreate` is set, a `rollingUpdate:` block must not be present.

### Tuning maxSurge and maxUnavailable

Two knobs under `spec.strategy.rollingUpdate` set the pace. Each is a whole number or a percentage of `replicas`.

- `maxSurge`: how many Pods above `replicas` may exist during the rollout. Default `25%`, rounded **up**.
- `maxUnavailable`: how many Pods below `replicas` may be unavailable. Default `25%`, rounded **down**.

```yaml
spec:
  replicas: 4
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
```

Worked defaults: with 10 replicas, surge is 25% of 10 = 2.5, rounded up to 3, and unavailable is 2.5 rounded down to 2. So at most 13 Pods exist and at least 8 are available. With 3 replicas, surge is 1 and unavailable is 0 (0.75 rounds down), so the rollout adds a new Pod first and only then removes an old one.

Patterns to remember: `maxSurge: 1, maxUnavailable: 0` is the zero-downtime, capacity-preserving setting (needs spare room on the nodes). `maxUnavailable: 1, maxSurge: 0` updates in place with no extra capacity. `maxSurge: 100%` is a blue/green style: the whole new set starts, then the old set goes. **Both cannot be zero**: the API refuses it, because the rollout could never move.

`k describe deploy web` shows the result as `RollingUpdateStrategy: 25% max unavailable, 25% max surge`.

### Rollout history and rollbacks

Every template change makes a revision, stored as an annotation (`deployment.kubernetes.io/revision`) on the matching ReplicaSet. The old ReplicaSets stay around, scaled to 0, so you can return to them.

```bash
k rollout history deploy/web
k rollout history deploy/web --revision=2
k rollout undo deploy/web
k rollout undo deploy/web --to-revision=1
```

Output looks like this:

```
REVISION  CHANGE-CAUSE
1         <none>
2         move to alpine 1.28
```

The CHANGE-CAUSE column is read from the `kubernetes.io/change-cause` annotation. Nothing fills it by itself. Set it with `k annotate deploy/web kubernetes.io/change-cause="move to alpine 1.28"` after the change. The old `--record` flag is deprecated and should not be used.

`history --revision=N` prints the Pod template of that revision, which is how you check what a rollback would restore. `rollout undo` goes back one revision by default; with `--to-revision` it picks a specific one. A rollback is not a time machine: it reuses the old ReplicaSet and gives it a **new, highest revision number**, so the number you rolled back to disappears from the list. Rolling back restores only the template; the replica count stays whatever it is now. Undoing to the revision that is already live changes nothing: kubectl prints that it skipped the rollback because the current template already matches.

`revisionHistoryLimit` (default 10) is how many old ReplicaSets are kept. Set to 0, you keep none and cannot roll back. A Deployment never rolls back by itself; a human or a pipeline does.

### Pause, restart and stuck rollouts

`k rollout pause deploy/web` freezes the Deployment: template edits are recorded but no new ReplicaSet appears. Make several changes, then `k rollout resume deploy/web` to roll them out as a single revision. You cannot `undo` a paused Deployment until it is resumed.

`k rollout restart deploy/web` rolls all Pods without changing the image. It stamps the Pod template with the annotation `kubectl.kubernetes.io/restartedAt`, which is a template change and so a normal rollout (and a new revision). Use it to pick up a changed ConfigMap or to recycle Pods.

A rollout that cannot progress is not rolled back. If the new Pods never become Ready (bad image tag, failing probe, no room to schedule, a container that crashes at start), the old Pods keep serving, within the limits above. After `progressDeadlineSeconds` (default 600) the condition `Progressing` turns `False` with reason `ProgressDeadlineExceeded` and `rollout status` fails. The diagnosis path is: `k rollout status`, `k get rs` (new RS has desired Pods but none ready), `k describe pod` for the new Pod's events, then fix forward or `rollout undo`. For a crashing container, `k logs POD -n NS --previous` shows why the last start died (a status of `CrashLoopBackOff` means the kubelet keeps restarting it with growing pauses).

### Exam traps

- Scaling does not create a revision; `rollout restart` does.
- `CHANGE-CAUSE` shows `<none>` unless you annotate. `--record` is deprecated.
- After `rollout undo`, revision numbers are re-assigned: the target's old number is gone and a new highest one appears.
- `set image` needs the container's real name, not the Deployment's name. Read it with `k get deploy web -o jsonpath='{.spec.template.spec.containers[*].name}'`.
- Percent rounding: surge up, unavailable down. 25% of 2 replicas gives surge 1, unavailable 0.
- `maxSurge` and `maxUnavailable` cannot both be 0.
- Forgetting `-n`: the task names a namespace, and `k get deploy` in `default` finds nothing or the wrong object.
- A Deployment set to `Recreate` rejects a `rollingUpdate` block.
- A stuck rollout leaves the old Pods running: "everything still works" does not mean the update succeeded.
- `revisionHistoryLimit: 0` removes the ability to roll back.

### Do it fast

```bash
k -n NS create deploy NAME --image=IMG --replicas=N
k -n NS create deploy NAME --image=busybox:1.37 -- sleep 3600
k -n NS scale deploy NAME --replicas=N
k -n NS set image deploy/NAME CONTAINER=IMG
k -n NS rollout status deploy/NAME --timeout=90s
k -n NS rollout history deploy/NAME [--revision=N]
k -n NS rollout undo deploy/NAME [--to-revision=N]
k -n NS rollout restart deploy/NAME
k -n NS annotate deploy/NAME kubernetes.io/change-cause="why"
k -n NS patch deploy NAME -p '{"spec":{"strategy":{"rollingUpdate":{"maxSurge":1,"maxUnavailable":0}}}}'
```

`k -n NS edit deploy NAME` is a fine fallback on the exam when a patch is awkward (it opens vi). When you forget a field, `k explain deploy.spec.strategy.rollingUpdate` is faster than the browser. The doc page to search is "Deployments" under Workloads.
