### Where container output comes from

Kubernetes has no log database of its own. A container is a process, and everything that process writes to **stdout** and **stderr** is picked up by the container runtime (containerd here). The runtime writes each line to a file on the node, and the kubelet serves that file when the API server asks for it. So `kubectl logs` is a request that travels API server, then kubelet, then a file on the node that runs the Pod.

Three consequences matter on the exam:

- Only stdout and stderr count. An application that writes `/var/log/app.log` inside its own filesystem produces an empty `kubectl logs`. Images like `nginx` link their access and error logs to the standard streams on purpose.
- The log file belongs to the Pod. Delete the Pod and the node removes its logs. A Deployment that replaces Pods also replaces the logs you wanted.
- Logs are not events. Scheduling, image pulls, probe failures and OOM kills show up in `kubectl describe pod` and `kubectl get events`, not in the container's output. Start with the Pod status, then read the logs for the application's own explanation.

### Reading logs with kubectl logs

```bash
k logs web-0                       # one container, whole log
k logs web-0 -n shop --tail=20     # last 20 lines
k logs web-0 --since=10m           # only the last ten minutes
k logs web-0 --timestamps          # prefix each line with the runtime's RFC3339 time
k logs -f web-0                    # follow, Ctrl+C to stop
k logs deploy/web                  # the logs of one Pod picked from the Deployment
k logs job/nightly                 # same idea for a Job
```

`--since` takes a duration, `--since-time` takes an RFC3339 timestamp, and `--limit-bytes` caps the size. `kubectl logs` accepts `TYPE/NAME` for Pods, Deployments, StatefulSets, DaemonSets, ReplicaSets and Jobs. With a workload name it picks a single Pod and shows only that one. It does not merge all replicas.

Pods that have not started their container have no output yet. A Pod in `ContainerCreating` answers with an error saying the container is waiting to start, and a `Pending` Pod has no node, so nothing exists to read. Fix the scheduling or pull problem first.

### The right container and the previous instance

A Pod may hold several containers: regular ones, init containers and ephemeral debug containers. With more than one regular container `kubectl logs` does not stop you. It reads the first container (or the one named in the Pod annotation `kubectl.kubernetes.io/default-container`) and prints `Defaulted container "app" out of: app, shipper` on stderr. It is easy to read the wrong container and conclude that everything is fine.

```bash
k logs mixer -c shipper                 # a named container
k logs mixer -c seed                    # an init container works the same way
k logs mixer --all-containers=true      # every container, init ones included
k logs mixer --all-containers --prefix  # label each line with [pod/mixer/container]
k logs mixer -c app --previous          # the instance before the last restart (short form -p)
```

**Init containers** run before the app, one at a time. A Pod showing `Init:0/2`, `Init:Error` or `Init:CrashLoopBackOff` is stuck there, and the message that explains it is in that init container's log, so name it with `-c`. `kubectl describe pod` lists which init container failed and its exit code.

**The previous instance.** When a container crashes the kubelet restarts it with a new log file, and the same name. Status `CrashLoopBackOff` means the current instance is waiting out its back-off delay and usually has nothing to say. The crash message is in the instance that just died, which `--previous` returns. Only the most recent earlier instance is kept, and the flag fails with "previous terminated container not found" if the container has never restarted. Combine it with `-c` for multi-container Pods: `k logs mixer -c auth -p`.

`kubectl describe pod` shows `Last State: Terminated`, the reason (`Error`, `OOMKilled`) and the exit code. A code of 137 means the process was killed with SIGKILL, often by the OOM killer, and then the log may simply stop mid-flow with no error line.

**Worked example.** A Pod `billing-6d8f` in `shop` shows `CrashLoopBackOff`. Plain `k logs` is empty because the current instance has only just started. So:

```bash
k -n shop describe pod billing-6d8f | grep -A6 'Last State'   # Terminated, Error, Exit Code: 1
k -n shop logs billing-6d8f -p --tail=20                       # last words of the dead instance
```

The output ends with `FATAL: cannot open /etc/billing/app.conf: no such file or directory`.

The answer names a missing file, so the next stop is the volume and ConfigMap mounts in the Pod spec, not more logging.

### Many Pods at once: selectors, workloads and prefixes

To follow a whole application, select Pods by label:

```bash
k logs -l app=checkout --prefix                 # one stream per Pod, each line tagged
k logs -l app=checkout --prefix --tail=-1       # everything, not just the default ten lines
k logs -l app=checkout -f --max-log-requests=10 # follow more than five Pods
k logs -l app=checkout -c app --since=5m
```

Two defaults catch people. With `-l`, `--tail` becomes **10 lines per Pod**, while a single named Pod shows all lines. When counting or searching, add `--tail=-1`. And following a selector opens one stream per Pod and is capped by `--max-log-requests`, default 5, so a bigger set needs a higher value.

For counting on the exam, pipe into standard tools: `k logs -l app=checkout --tail=-1 | grep -c ERROR`. `--prefix` is what lets you say which Pod a line came from, for example `k logs -l app=shard --prefix --tail=-1 | grep FATAL`.

**Worked example.** One of four `shard` Pods in `data` is throwing `FATAL` lines and you must name it. `k -n data logs -l app=shard --prefix --tail=-1 | grep FATAL` prints `[pod/shard-2/db] FATAL: disk full`, so the Pod is `shard-2` and the container `db`. Without `--prefix` you would only see the message, without `--tail=-1` possibly nothing.

### Logs on the node

When the API server is down, `kubectl logs` cannot work, and for control plane problems you must go to the node. The runtime stores logs here:

```text
/var/log/pods/<namespace>_<pod-name>_<pod-uid>/<container-name>/<restart-count>.log
/var/log/containers/<pod-name>_<namespace>_<container-name>-<container-id>.log   (symlink to the file above)
```

The restart counter is the file name, so `0.log` is the first instance and `1.log` the one after the first restart. This is also how a previous instance remains readable. Each line uses the CRI format: time, stream, a flag and the text.

```text
2026-12-15T09:14:02.514736211Z stderr F level=error msg="dial tcp: connection refused"
```

`stdout` or `stderr` names the stream, and the flag is `F` for a full line or `P` for a partial one that was split. Because the path holds a uid you do not know, use a wildcard: `tail -n 20 /var/log/pods/kube-system_kube-apiserver-*/kube-apiserver/*.log`.

`crictl` talks to containerd directly, with no API server involved:

```bash
crictl ps -a --name kube-apiserver     # -a includes exited containers
crictl logs --tail=30 <container-id>
crictl logs -f <container-id>
```

If a control plane static Pod will not start, `crictl ps -a` shows the exited container and `crictl logs` its last words. Daemon logs, such as those of the kubelet and containerd, are in the journal:

```bash
journalctl -u kubelet -n 50 --no-pager
journalctl -u kubelet --since "10 min ago" --no-pager
journalctl -u containerd -p err --no-pager
```

`-n` limits the lines, `--since` the time window and `-p err` the severity. Run these on the node, as root.

**Rotation.** The kubelet rotates container logs. The settings are `containerLogMaxSize` (default `10Mi`) and `containerLogMaxFiles` (default `5`) in the kubelet configuration, normally `/var/lib/kubelet/config.yaml`. After rotation `kubectl logs` returns only the newest file, so older lines exist only as rotated files on the node.

### Sidecars, attach and debugging distroless images

Some applications write only to files. The **streaming sidecar pattern** fixes this without touching the application: share an `emptyDir` between the app and a second container that tails the file to its own stdout, then read it with `-c`.

```yaml
spec:
  containers:
  - name: app
    image: busybox:1.37
    command: ["sh", "-c", "while true; do echo \"$(date) ok\" >> /var/log/app/app.log; sleep 2; done"]
    volumeMounts:
    - {name: logs, mountPath: /var/log/app}
  - name: log-tail
    image: busybox:1.37
    command: ["sh", "-c", "tail -n+1 -F /var/log/app/app.log"]
    volumeMounts:
    - {name: logs, mountPath: /var/log/app}
  volumes:
  - name: logs
    emptyDir: {}
```

A sidecar declared as an init container with `restartPolicy: Always` (a native sidecar) starts before the app and stays up for the life of the Pod; read it with `-c` like any other.

`kubectl attach POD -c app` connects to the main process of a running container and shows its output as it comes. It does not start a new process, which is the difference from `exec`. Add `-i -t` only if the Pod was created with `stdin: true` and `tty: true`.

Minimal images ("distroless") have no shell, so you cannot `exec` into them. `kubectl logs` still works. To look around the filesystem, add an ephemeral container: `k debug -it POD --image=busybox:1.37 --target=app`. The `--target` flag shares the process namespace with the app container. For a look at the node's own files, `k debug node/NAME -it --image=busybox:1.37` mounts the node filesystem at `/host`.

### Which tool when?

```text
Pod exists, API server answers  ->  k describe pod / k get events   (why it is not running)
                                    k logs [-c C] [-p]              (what the app said)
API server down or Pod is static -> ls /var/log/pods | grep NAME ; crictl ps -a ; crictl logs ID
kubelet or containerd misbehaves -> journalctl -u kubelet|containerd -n 50 --no-pager
No shell in the image            -> k debug -it POD --image=busybox:1.37 --target=C
```

Work down this list only as far as the symptom forces you. Most exam tickets end at the first two lines.

### Exam traps

- A multi-container Pod without `-c` reads the first container. Check the `Defaulted container` line on stderr.
- A crashing container needs `-p`. Plain `kubectl logs` in CrashLoopBackOff is empty or shows the wrong run.
- `-l` limits each Pod to 10 lines unless you pass `--tail=-1`. Counts from the default are too low.
- `kubectl logs deploy/web` reads one Pod only. It is not a summary of all replicas.
- Reading logs is a permission: RBAC needs the sub-resource `pods/log`, so granting `pods` alone is not enough.
- The answer is often in `describe` or the events, not in the logs (image pull errors, unschedulable Pods, failing probes).
- Deleting or rolling the Pod destroys the evidence. Save the logs to `/opt/answers` before you fix anything.
- On the node the wildcard is the uid: do not guess it. `ls /var/log/pods | grep <pod-name>` finds it.
- The restart counter in the file name starts at 0, so `1.log` is the first restart, not the first run.

### Do it fast

```bash
k logs POD -c CONTAINER -p --tail=50
k logs -l app=NAME --prefix --tail=-1 | grep -c ERROR
k logs POD --all-containers --prefix > /opt/answers/all.txt
k describe pod POD | grep -A8 'Last State'
ls /var/log/pods | grep POD
crictl ps -a --name NAME ; crictl logs --tail=40 ID
```

Search the docs for "kubectl logs" (the command reference) and "Logging Architecture" (node-level files, rotation and the sidecar patterns). The `kubectl logs --help` text lists every flag and also works offline.
