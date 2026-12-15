### What a Deployment really is

A Deployment is a controller that keeps a stateless application at a declared shape: this image, this many replicas, this update policy. It does not run Pods itself. It owns **ReplicaSets**, and each ReplicaSet owns Pods. The chain is Deployment, then ReplicaSet, then Pod, and you will read it back in the names: Pod `web-5d8f7b9c6-x2k4q` belongs to ReplicaSet `web-5d8f7b9c6`, which belongs to Deployment `web`. The middle part of the name is the `pod-template-hash` label, a hash of the Pod template. The ReplicaSet selector includes that label, which is how two ReplicaSets of the same Deployment never fight over the same Pods.

```text
Deployment web            desired state: image, replicas, strategy
   |  owns
   +--> ReplicaSet web-5d8f7b9c6   (template hash A, current revision 2)  replicas 3
   |        +--> Pod web-5d8f7b9c6-x2k4q
   |        +--> Pod web-5d8f7b9c6-m7n2p
   |        +--> Pod web-5d8f7b9c6-t9w5z
   +--> ReplicaSet web-84c6d7f58   (template hash B, revision 1, kept for rollback)  replicas 0
```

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

A rollout is just two ReplicaSets trading Pods. Here is `replicas: 4` with `maxSurge: 1` and `maxUnavailable: 0`, step by step (a Pod counts as available only once Ready):

```text
step  old RS   new RS   total   available   what the controller does
 0      4        0        4        4        steady state, template just changed
 1      4        1        5        4        surge: start 1 new Pod (ceiling 4+1 = 5)
 2      3        1        4        4        new Pod Ready (5 available for a moment), so one old Pod may go
 3      3        2        5        4        surge again
 4      2        2        4        4        ...
 ...
 9      0        4        4        4        old RS at 0, kept as history
```

The controller never goes above `replicas + maxSurge` Pods and never below `replicas - maxUnavailable` available Pods. If the new Pod in step 1 never becomes Ready, the rollout simply sits there with 4 old Pods serving: that is the "stuck rollout" you will be asked to diagnose.

**Worked example 1: a rollout with a typo in the tag.** Task: in namespace `shop`, update Deployment `cart` (3 replicas, container `nginx`) to `nginx:1.28-alpine`, and make sure it really finished.

```bash
k -n shop set image deploy/cart nginx=nginx:1.28-alpne      # the typo
k -n shop rollout status deploy/cart --timeout=30s
```
```text
deployment.apps/cart image updated
Waiting for deployment "cart" rollout to finish: 1 out of 3 new replicas have been updated...
error: timed out waiting for the condition
```

`rollout status` failing is your signal. Follow the chain down:

```bash
k -n shop get rs
k -n shop get pods
k -n shop describe pod -l app=cart | grep -A3 Events
```
```text
NAME             DESIRED   CURRENT   READY   AGE
cart-6b7c9d5f4  3         3         3       12m
cart-7f9d8c6b5  1         1         0       40s

cart-7f9d8c6b5-q8m2z   0/1   ErrImagePull   0   40s
Warning  Failed  Failed to pull image "nginx:1.28-alpne": manifest unknown
```

The new ReplicaSet has one Pod and none ready, the old one still has 3 healthy Pods: the default 25% surge allowed one extra, the zero unavailable floor blocked the rest. Users never noticed, which is why a stuck rollout is easy to miss. Fix forward with the right tag, or go back:

```bash
k -n shop rollout undo deploy/cart
k -n shop rollout status deploy/cart
k -n shop get deploy cart -o jsonpath='{.spec.template.spec.containers[0].image}'
```

Verify by reading the image back, not by trusting the "rolled back" message. If you wait long enough, `k get deploy cart -o jsonpath='{.status.conditions[?(@.type=="Progressing")].reason}'` prints `ProgressDeadlineExceeded` once `progressDeadlineSeconds` (default 600) has passed.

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

Setting `maxUnavailable: 100%` (or equal to `replicas`) is legal (only both-zero is refused): the old Pods may all go at once while the new ones start. It is fast and has a gap, so use it only when the task says downtime is acceptable.

**Worked example 2: zero-downtime pace.** Task: Deployment `catalog` in namespace `store` has 4 replicas and nodes with spare room for one extra Pod. Make updates add one Pod first and never take an old one away until its replacement is Ready, then roll it to `nginx:1.28-alpine`.

```bash
k -n store patch deploy catalog -p '{"spec":{"strategy":{"rollingUpdate":{"maxSurge":1,"maxUnavailable":0}}}}'
k -n store set image deploy/catalog nginx=nginx:1.28-alpine
k -n store get rs -w
```
```text
NAME               DESIRED   CURRENT   READY   AGE
catalog-5f7b8c9d6  4         4         4       20m
catalog-79d6c7b84  1         1         0       2s
catalog-79d6c7b84  1         1         1       6s
catalog-5f7b8c9d6  3         3         3       6s
catalog-79d6c7b84  2         2         1       6s
```

Check the strategy with `k -n store describe deploy catalog | grep RollingUpdateStrategy`, which should read `0 max unavailable, 1 max surge`, and confirm the finish with `rollout status`. Order does not matter for the result here: the patch changes only the strategy, so it creates no revision, and the `set image` creates the one rollout.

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

```text
pause  -->  edit image, set resources, set env   (recorded, nothing rolls)  -->  resume  -->  ONE new ReplicaSet
```

**Worked example 3: batch several edits into one revision.**

```bash
k -n shop rollout pause deploy/cart
k -n shop set image deploy/cart nginx=nginx:1.28-alpine
k -n shop set resources deploy/cart -c nginx --requests=cpu=100m
k -n shop rollout resume deploy/cart
k -n shop rollout status deploy/cart
k -n shop rollout history deploy/cart
```
```text
REVISION  CHANGE-CAUSE
1         <none>
2         <none>
```

Without the pause the two edits would have produced revisions 2 and 3. Verify with `history`: a single new revision means the batching worked.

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
