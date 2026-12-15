### The Pod and its manifest

A Pod is the smallest thing Kubernetes schedules. It is one or more containers that are always placed on the same node, start together, share one network identity and can share storage. Deployments, Jobs and DaemonSets all create Pods from a template, so the Pod spec underpins the whole exam.

Every Pod has the four top-level fields every object has, plus a `spec`:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: hello
  namespace: demo
  labels:
    app: hello
spec:
  containers:
  - name: web
    image: nginx:1.27-alpine
    ports:
    - containerPort: 80
```

Only `name` and `image` per container are required. `ports` is documentation: a container listens on whatever port its process opens, whether or not it is listed. Containers need a name that is unique inside the Pod; you use that name later with `-c`.

```text
 Pod "hello"  (one IP, one network namespace, one node)
 +-------------------------------------------------------+
 |  initContainers (in order, each exits 0)  -->  containers (start together)  |
 |   [prepare] -> [shipper*]                      [web] [reader]               |
 |                       * native sidecar keeps running                        |
 |  volumes: emptyDir "shared"  mounted by name in several containers          |
 +-------------------------------------------------------+
```

A bare Pod is not self-healing: if its node dies, nobody recreates it. On the exam you still create bare Pods constantly as quick tests. Do not write the YAML from scratch, generate it:

```bash
k run hello --image=nginx:1.27-alpine --port=80 --labels=app=hello -n demo
k run hello --image=nginx:1.27-alpine --dry-run=client -o yaml > pod.yaml
```

Most of a running Pod's spec is **immutable**. You can change a container's `image` (for init containers too), `activeDeadlineSeconds` and tolerations; resizing CPU and memory is a separate in-place operation covered with resources in a later module. Commands, ports, volumes and `restartPolicy` cannot change. The API answers `Forbidden: pod updates may not change fields other than ...`. To change anything else, delete and recreate the Pod, or run `k replace --force -f pod.yaml`. Deletion waits up to `terminationGracePeriodSeconds` (30 by default), so `k delete pod` can look slow.

### command, args and env

A container image carries an ENTRYPOINT and a CMD. Kubernetes overrides them with two fields, and the names are the classic trap:

| Pod spec sets | What runs |
|---|---|
| nothing | image ENTRYPOINT and image CMD |
| `command` only | `command`; the image CMD is ignored |
| `args` only | image ENTRYPOINT with `args` instead of CMD |
| both | `command` followed by `args` |

So `command` replaces the ENTRYPOINT and `args` replaces the CMD. Setting only `command: ["--port=8080"]` on an image whose ENTRYPOINT is the program breaks it, because the program itself is gone. The `busybox` image has no ENTRYPOINT and the CMD `sh`; with no terminal attached the shell exits at once, so a bare busybox Pod ends in `CrashLoopBackOff`. Give it a long-running command such as `sleep 3600`.

```yaml
  containers:
  - name: worker
    image: busybox:1.37
    command: ["sh", "-c", "echo $GREETING from $POD_NAME; sleep 3600"]
    env:
    - name: GREETING
      value: "hello"
    - name: POD_NAME
      valueFrom:
        fieldRef:
          fieldPath: metadata.name
```

Env `value` is always a string: write `value: "8080"`, not `value: 8080`, or the API rejects the manifest. `fieldRef` pulls Pod fields such as `metadata.name`, `metadata.namespace`, `status.podIP` and `spec.nodeName`. Kubernetes itself expands `$(NAME)` inside `command` and `args` using the container's env; inside `sh -c` a plain `$NAME` is expanded by the shell. Env from ConfigMaps and Secrets is covered in its own module.

With `kubectl run`, everything after `--` becomes `args`; add `--command` to make it the `command`:

```bash
k run w --image=busybox:1.37 --env=GREETING=hi --command -- sleep 3600
```

Worked example. Task: in namespace `demo`, create Pod `greeter` (image `busybox:1.37`) that prints `hello from <its own Pod name>` once and then keeps sleeping, with the env var `GREETING=hello`.

```bash
k -n demo run greeter --image=busybox:1.37 --env=GREETING=hello --dry-run=client -o yaml \
  --command -- sh -c 'echo $GREETING from $POD_NAME; sleep 3600' > greeter.yaml
```

The flags cannot express `fieldRef`, so add under the container, next to the generated `env` entry:

```yaml
    - name: POD_NAME
      valueFrom:
        fieldRef:
          fieldPath: metadata.name
```

```bash
k apply -f greeter.yaml
k -n demo logs greeter
 # hello from greeter
k -n demo get pod greeter
 # NAME      READY   STATUS    RESTARTS   AGE
 # greeter   1/1     Running   0          9s
```


### Phases, container states and restartPolicy

The Pod **phase** is a coarse summary in `.status.phase`: `Pending` (accepted but not all containers started: waiting for a node, pulling images, running init containers), `Running` (bound to a node, at least one container running or restarting), `Succeeded` (every container exited 0 and will not restart), `Failed` (every container ended and at least one failed) and `Unknown` (node unreachable).

Each container has its own **state**: `Waiting` (with a reason such as `ContainerCreating`, `ImagePullBackOff`, `CrashLoopBackOff`), `Running`, or `Terminated` (with an exit code and reason such as `Completed`, `Error`, `OOMKilled`). The `STATUS` column of `k get pod` is not the phase: it is a computed string showing the most useful reason, for example `Init:0/2`, `ErrImagePull` or `Completed`.

`spec.restartPolicy` decides what the kubelet does when a container exits. It is set per Pod (init containers may carry their own, which is how native sidecars work):

- `Always` (default): restart on any exit, even exit 0. Wrong for one-shot tasks.
- `OnFailure`: restart only on a non-zero exit.
- `Never`: never restart; the Pod ends `Succeeded` or `Failed`.

Restarts use an exponential back-off that doubles from 10 seconds up to 5 minutes, which is what `CrashLoopBackOff` means: the container crashed and the kubelet is waiting before the next try. Read the cause with `k logs POD --previous` (the last crashed run) and `k describe pod POD` (exit code, events).

### Labels, selectors and annotations

Labels are key/value pairs on any object. Services, Deployments, NetworkPolicies and you all select by label. Keys may have a DNS prefix (`app.kubernetes.io/name`); values are at most 63 characters of alphanumerics, `-`, `_` and `.`, starting and ending alphanumeric. **Annotations** are free-form metadata for tools and humans (change causes, contact addresses, long strings) and can never be selected on.

```bash
k label pod web tier=front            # add
k label pod web tier=back --overwrite  # change: --overwrite is mandatory
k label pod web tier-                  # remove: trailing dash
k annotate pod web contact=ops-team
k get pods --show-labels
k get pods -L app,tier                 # labels as columns
```

Selectors come in two flavours. Equality-based: `app=web`, `app==web`, `tier!=db`. Set-based: `env in (prod,qa)`, `tier notin (db,cache)`, `canary` (key exists), `!canary` (key absent). A comma between requirements means AND; there is no OR, so use a set. Quote anything with spaces or `!`:

```bash
k get pods -l 'app=web,tier!=db'
k get pods -l 'env in (prod,qa),!canary'
k delete pods -l app=old -n demo
```

In manifests, Services use a plain map (`selector: {app: web}`), while Deployments, ReplicaSets and Jobs use `matchLabels` and `matchExpressions` (`operator: In|NotIn|Exists|DoesNotExist`). Selecting also drives ownership: if you strip the matching label from a Pod that a ReplicaSet owns, the ReplicaSet releases it and starts a replacement. The old Pod lives on as an orphan.

### Shared network and volumes

All containers in a Pod share one network namespace: one IP, one port space. They reach each other on `localhost`, and two containers cannot listen on the same port; the second to start fails with "address already in use". They do not share a filesystem. To exchange files, declare a volume at Pod level and mount it in each container that needs it, usually an `emptyDir`, which lives as long as the Pod and survives container restarts. By default they do not see each other's processes either; `shareProcessNamespace: true` changes that.

```yaml
spec:
  volumes:
  - name: shared
    emptyDir: {}
  containers:
  - name: app
    image: busybox:1.37
    command: ["sh", "-c", "while true; do date >> /out/app.log; sleep 2; done"]
    volumeMounts:
    - {name: shared, mountPath: /out}
  - name: reader
    image: busybox:1.37
    command: ["sh", "-c", "touch /in/app.log; tail -F /in/app.log"]
    volumeMounts:
    - {name: shared, mountPath: /in}
```

The volume is defined once under `volumes` and mounted by `name`; the mount paths may differ. Common patterns are the sidecar (log shipper), the ambassador (a local proxy to the outside) and the adapter (reformats output for a consumer).

### Init containers and native sidecars

**Init containers** are listed under `initContainers`. They run one at a time in the order written, each must exit 0 before the next starts, and only after all succeed do the regular containers start. They suit setup work: waiting for a dependency, generating a config file into a shared volume. While they run, the STATUS column shows `Init:0/2`; a failing one shows `Init:Error` or `Init:CrashLoopBackOff`, and with `restartPolicy: Never` a failed init container fails the whole Pod. Init containers do not rerun when an app container restarts, but do rerun if the Pod's sandbox is recreated, so make them idempotent.

A **native sidecar** is an init container with `restartPolicy: Always` (stable since Kubernetes 1.33). It starts in order like any init container, but the kubelet does not wait for it to finish, only for it to start (or pass its startup probe). It then keeps running next to the app, restarts when it dies, and is stopped after the app containers on shutdown. Unlike a regular container used as a sidecar, it is guaranteed to be up before the app and it does not stop a Job from completing.

```yaml
spec:
  initContainers:
  - name: prepare            # runs to completion first
    image: busybox:1.37
    command: ["sh", "-c", "echo ready > /work/state"]
    volumeMounts:
    - {name: work, mountPath: /work}
  - name: shipper            # native sidecar: keeps running
    image: busybox:1.37
    restartPolicy: Always
    command: ["sh", "-c", "touch /work/log; tail -F /work/log"]
    volumeMounts:
    - {name: work, mountPath: /work}
  containers:
  - name: app
    image: nginx:1.27-alpine
  volumes:
  - name: work
    emptyDir: {}
```

```text
 start:   prepare (runs, exits 0) --> shipper (starts, keeps running) --> app starts
 running: shipper + app run side by side; shipper restarts on its own if it dies
 stop:    app stops first, then shipper
```

Worked example. Task: Pod `site` in `demo` must wait for an init container that writes `/work/index.html`, serve that file with nginx, and a sidecar must tail an access log. Reading the Pod while it starts:

```bash
k -n demo get pod site -w
 # NAME   READY   STATUS     RESTARTS   AGE
 # site   0/2     Init:0/2   0          2s
 # site   0/2     Init:1/2   0          4s      # init 1 done, the sidecar is starting
 # site   2/2     Running    0          7s      # sidecar counts in READY
k -n demo logs site -c prepare                 # logs of the finished init container
k -n demo exec site -c app -- cat /usr/share/nginx/html/index.html
```

`READY 2/2` means one app container plus the sidecar; a plain init container never counts in READY. 
An ordinary init container that never exits (a `tail -f`, a `sleep infinity`) blocks the Pod in `Init:0/N` forever. The fix is not a longer wait: either it should finish, or it should be a sidecar with `restartPolicy: Always`.

### Inspecting and debugging containers

```bash
k get pod web -o wide                      # node and Pod IP
k describe pod web                         # states, exit codes, events
k logs web -c app                          # one container
k logs web -c app --previous               # the crashed run
k logs web --all-containers --tail=20
k logs web -c prepare                      # an init container
k exec -it web -c app -- sh
k get pod web -o jsonpath='{.status.containerStatuses[*].restartCount}'
```

The classic one-off test is a throwaway Pod: `k run tmp --rm -it --image=busybox:1.37 --restart=Never -n demo -- wget -qO- http://web` prints the answer and deletes the Pod. Note the `--` in both `run` and `exec`: everything after it is the command to run in the container, not a kubectl flag.

Worked example. Task: Pod `batch` in `demo` shows `CrashLoopBackOff`. Find the cause from outside:

```bash
k -n demo get pod batch
 # NAME    READY   STATUS             RESTARTS      AGE
 # batch   0/1     CrashLoopBackOff   4 (32s ago)   2m
k -n demo describe pod batch | grep -A6 'Last State'
 #     Last State:     Terminated
 #       Reason:       Error
 #       Exit Code:    2
k -n demo logs batch --previous
 # sh: can't open '/scripts/run.sh': No such file or directory
```

Exit code 2 plus the previous log says the command ran and failed on a missing file: a wrong path or a missing volume mount, not an image problem (that would be `ImagePullBackOff`). Fix it in the manifest, delete the Pod and recreate (the command cannot be changed in place), then check that `RESTARTS` stays at 0. An exit code of 137 with reason `OOMKilled` would point at memory limits instead.

Without `-c`, `logs` and `exec` pick the first container (or the one named in the annotation `kubectl.kubernetes.io/default-container`) and print `Defaulted container "app" out of: app, shipper (init)`. Init containers are reached with `-c` as well.

When the image has no shell or you need tools, add an **ephemeral container** to the live Pod: `k debug -it web --image=busybox:1.37 --target=app`. It shares the network namespace, and with `--target` the process namespace of that container. Ephemeral containers cannot be removed, restarted or given ports or probes. `k debug web -it --copy-to=web-dbg --image=busybox:1.37` makes a modified copy instead.

### Exam traps

- `command` replaces ENTRYPOINT, `args` replaces CMD. Putting program arguments under `command` on an image with an ENTRYPOINT makes the container fail to start.
- A bare `busybox` Pod with no command exits immediately and ends in `CrashLoopBackOff`.
- `restartPolicy: Always` restarts even a successful container. One-shot work needs `Never` or `OnFailure`, and you must recreate the Pod to change it.
- Env values must be strings: quote numbers and booleans (`value: "8080"`).
- `k label ... key=newvalue` without `--overwrite` fails when the key exists.
- A comma in a selector is AND. For OR on one key use `in (a,b)`; annotations cannot be selected on.
- An init container that never exits blocks the Pod; a native sidecar needs `restartPolicy: Always` inside `initContainers`.
- `STATUS` is not the phase. `Completed` is a container reason; the phase of that Pod is `Succeeded`.

### Do it fast

```bash
k -n NS run NAME --image=IMG --port=80 --labels=a=b,c=d --env=K=V
k -n NS run NAME --image=busybox:1.37 --restart=Never --command -- sh -c 'echo hi'
k -n NS run NAME --image=IMG --dry-run=client -o yaml > pod.yaml
k -n NS get pods -l 'env in (a,b),tier!=x' --show-labels
k -n NS label pod NAME key=val [--overwrite]    # key- removes
k -n NS annotate pod NAME key=val
k -n NS logs NAME -c CTR [--previous]
k -n NS exec NAME -c CTR -- CMD
k -n NS debug NAME -it --image=busybox:1.37 --target=CTR
k -n NS get pod NAME -o jsonpath='{.status.phase}'
k explain pod.spec.initContainers.restartPolicy
```

`k explain pod.spec --recursive` lists every field when you forget a name. Probes, `resources` and `securityContext` are also part of the Pod spec but belong to later modules. The doc pages to search are "Pods", "Init Containers", "Sidecar Containers" and "Labels and Selectors".
