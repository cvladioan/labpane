### Requests and limits: two different jobs

Every container can declare two numbers per resource. They are read by different components and do different things.

- A **request** is what the container is promised. The scheduler uses it to pick a node, and the kubelet uses it to set the container's share of CPU under contention and to rank Pods when the node runs short of memory.
- A **limit** is a ceiling the container may not cross. The kubelet and the container runtime enforce it through cgroups while the container runs.

The scheduler never looks at limits and never looks at what a Pod actually uses. It adds up requests. That is the single most important sentence of this module.

```yaml
spec:
  containers:
  - name: app
    image: nginx:1.27-alpine
    resources:
      requests:
        cpu: 250m
        memory: 128Mi
      limits:
        cpu: 500m
        memory: 256Mi
```

```text
              request                          limit
                |                                |
  scheduler: "does it fit?"          kubelet + cgroups: "stop at this ceiling"
  kubelet: CPU share, eviction rank   CPU -> throttled   memory -> OOMKilled
```

Defaulting rules you must know: if you set a limit and no request, the request is copied from the limit. If you set a request and no limit, there is no limit at all (unless a LimitRange adds one). A request larger than the limit is rejected at admission. Resources are set per container, not per Pod; `kubectl describe pod` shows them per container and prints the Pod's `QoS Class`.

Worked example: Deployment `web` in `shop` must request 100m CPU and 64Mi, capped at 200m and 128Mi.

```bash
k -n shop set resources deploy/web -c=nginx --requests=cpu=100m,memory=64Mi --limits=cpu=200m,memory=128Mi
k -n shop rollout status deploy/web
k -n shop get pod -l app=web -o jsonpath='{.items[0].spec.containers[0].resources}'
```

```text
{"limits":{"cpu":"200m","memory":"128Mi"},"requests":{"cpu":"100m","memory":"64Mi"}}
```

The rollout proves the template changed (new Pod names); the jsonpath on a Pod proves the numbers reached the running object.

You rarely write this block by hand on the exam. The imperative way works on workload objects:

```bash
k -n shop set resources deploy/web -c=nginx --requests=cpu=100m,memory=64Mi --limits=cpu=200m,memory=128Mi
k -n shop get deploy web -o jsonpath='{.spec.template.spec.containers[0].resources}'
```

`set resources` edits the Pod template, so it starts a rollout. `-c` names the container; leave it out and every container is changed. `kubectl create deployment` and `kubectl run` have no flags for resources, so generate YAML with `--dry-run=client -o yaml` and add the block, or create first and run `set resources`.

*Also on the exam:* Kubernetes also lets you declare an overall budget for the whole Pod in `spec.resources` (pod-level resources). The container-level fields remain what you will use almost everywhere. Two related facts: `ephemeral-storage` can be requested and limited like CPU and memory, and a Pod that exceeds its ephemeral-storage limit is evicted; and CPU and memory of a running container can be resized in place through the Pod's `resize` subresource, where each container's `resizePolicy` says whether the change needs a restart.

### Units: m, Mi and M

CPU is measured in cores. `1` is one core, `0.5` and `500m` are the same half core, and `m` means thousandths. The smallest useful step is `1m`. A core is a core whether the node is big or small, so `4` on a 2-core node can never be scheduled.

Memory is measured in bytes with suffixes. The binary suffixes `Ki`, `Mi`, `Gi` are powers of 1024; the decimal ones `k`, `M`, `G` are powers of 1000. So `128Mi` is 134,217,728 bytes and `128M` is 128,000,000 bytes. The difference is about 5%, which is rarely a problem but can decide whether a container is killed.

Two traps live here. Suffixes are case sensitive: `128mi` is invalid, and `m` with memory means milli-bytes, so `memory: 512m` is half a byte and `memory: 400m` is nonsense that the API accepts. And a CPU value without the `m` is whole cores, so `cpu: 250` asks for 250 cores and the Pod will sit Pending forever.

### QoS classes

When the Pod is created, Kubernetes derives a **QoS class** from its resources and stores it in `status.qosClass`. It cannot change afterwards.

- **Guaranteed**: every container, init containers included, has both CPU and memory limits and requests, and request equals limit for each. Setting only limits is enough, because requests are copied.
- **BestEffort**: no container has any request or limit.
- **Burstable**: everything else, such as a request without a limit, or limits that differ from requests, or only memory set.

```bash
k get pod web -o jsonpath='{.status.qosClass}'
k get pods -o custom-columns=NAME:.metadata.name,QOS:.status.qosClass
```

```text
every container has cpu+memory limits AND requests == limits?  --yes--> Guaranteed
                       | no
any container has any request or limit?                         --yes--> Burstable
                       | no
                    BestEffort
```

Worked example: three Pods in `resl`: `a` with `limits: {cpu: 100m, memory: 64Mi}` only, `b` with `requests: {cpu: 100m}` only, `c` with nothing. `a` is Guaranteed (requests copy limits), `b` is Burstable, `c` is BestEffort. Check them all at once with the custom-columns command above, and remember the class cannot be edited afterwards.

The class matters when a node runs out of memory. The kubelet evicts BestEffort Pods first, then Burstable Pods that use more than they requested, and Guaranteed Pods last. The kernel OOM killer follows the same order through its score for each container. It is not a scheduling tool: a Guaranteed Pod is not placed differently, and the class says nothing about priority between nodes.

### Node allocatable and scheduling on requests

A node reports **capacity** (what the machine has) and **allocatable** (capacity minus what is reserved for the system, the kubelet and eviction thresholds). The scheduler places a Pod only on a node where the Pod's requests, added to the requests of the Pods already there, fit within allocatable. A Pod's effective request is the sum over its app containers, or the largest init container if that is bigger.

```bash
k describe node cka-worker     # read Allocatable and "Allocated resources"
k top node                     # actual usage, from metrics-server
```

"Allocated resources" is the sum of requests (and of limits) of Pods on the node, with percentages of allocatable. It is a bookkeeping number, not usage. A node can be 95% requested and nearly idle, and a new Pod will still be refused. `kubectl top` is the opposite: real usage, which the scheduler ignores.

Worked arithmetic: `cka-worker` has allocatable CPU 2000m and system Pods already request 200m, leaving 1800m. Pods `a` (600m) and `b` (700m) are placed, leaving 500m. Pod `c` requests 800m, so it stays Pending although `k top node` shows the node almost idle. Verify with `k describe node cka-worker` (Allocated resources `cpu 1500m (75%)`) and `k describe pod c`.

When nothing fits, the Pod stays Pending and the event says why:

```
Warning  FailedScheduling  default-scheduler  0/2 nodes are available: 1 Insufficient cpu, 1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: }. preemption: 0/2 nodes are available: 1 No preemption victims found for incoming pod, 1 Preemption is not helpful for scheduling.
```

`Insufficient cpu` or `Insufficient memory` means the request is too large for the free allocatable space; shrink the request, scale something else down, or add capacity.

### OOMKilled and CPU throttling

CPU is compressible and memory is not, so the two limits fail differently.

When a container tries to use more **memory** than its limit, the kernel kills it. The container ends with reason `OOMKilled` and exit code 137 (128 plus signal 9). With the default `restartPolicy: Always` it restarts, and after a few rounds the Pod shows `CrashLoopBackOff` while `lastState` keeps the evidence.

```bash
k describe pod web-0 | grep -A5 'Last State'
k get pod web-0 -o jsonpath='{.status.containerStatuses[0].lastState.terminated.reason}'
```

Worked example: Pod `leak` limited to 64Mi restarts again and again.

```bash
k get pod leak
k get pod leak -o jsonpath='{.status.containerStatuses[0].lastState.terminated.reason}/{.status.containerStatuses[0].lastState.terminated.exitCode}'
```

```text
NAME   READY   STATUS             RESTARTS      AGE
leak   0/1     CrashLoopBackOff   4 (31s ago)   2m
OOMKilled/137
```

Reason `OOMKilled` with a limit set means the container itself crossed its memory limit. Raise the limit (via the controller's template, since Pod resources are immutable except through resize) and verify `RESTARTS` stops growing.

Do not confuse this with **eviction**. Eviction is the kubelet removing a whole Pod because the node is short of memory or disk; the Pod ends `Failed` with reason `Evicted`. OOMKilled is one container hitting its own limit, and the usual fix is a higher memory limit or a leak fix. Exit code 137 alone only says SIGKILL; the reason field says why.

When a container wants more **CPU** than its limit, it is not killed. It is throttled: the limit becomes a quota of CPU time per 100 ms window, and when the quota is used up the container waits for the next window. The symptom is latency and slow work with no restarts and no events. CPU requests, in contrast, only set a relative share that matters under contention. A request is never a cap.

### LimitRange: defaults and guard rails

A **LimitRange** is a namespaced object that acts at Pod admission. It can supply defaults for containers that omit resources and reject Pods outside a range.

```yaml
apiVersion: v1
kind: LimitRange
metadata:
  name: container-limits
  namespace: dev
spec:
  limits:
  - type: Container
    defaultRequest: {cpu: 100m, memory: 64Mi}
    default:        {cpu: 250m, memory: 128Mi}
    min:            {cpu: 50m, memory: 32Mi}
    max:            {cpu: "1", memory: 512Mi}
    maxLimitRequestRatio: {cpu: "4"}
```

Worked example: with that LimitRange in `dev`, `k -n dev run p --image=nginx:1.27-alpine` produces a Pod whose container shows requests 100m/64Mi and limits 250m/128Mi, so its class is Burstable. A Pod asking for `limits.cpu: 2` is refused at once, because it is above `max`. Check with `k -n dev get pod p -o jsonpath='{.spec.containers[0].resources}'` and `k -n dev describe limitrange`.

`defaultRequest` fills a missing request and `default` fills a missing limit. `min` and `max` bound each container's values, and `maxLimitRequestRatio` caps limit divided by request. There is also `type: Pod` (bounds on the sum for the Pod) and `type: PersistentVolumeClaim` (storage size). There is no imperative `create limitrange`, so write YAML.

A LimitRange affects only Pods created after it exists; running Pods keep their values. A rejected Pod gives errors like `maximum cpu usage per Container is 1, but limit is 2` or `cpu max limit to request ratio per Container is 4, but provided ratio is 10.000000`. With a Deployment, the Deployment is created fine and the failure shows up on the ReplicaSet: `k describe rs` or `k get events` reveal `FailedCreate`.

### ResourceQuota: a budget per namespace

A **ResourceQuota** caps the total a namespace may consume. Compute keys are `requests.cpu`, `requests.memory`, `limits.cpu`, `limits.memory` (plain `cpu` and `memory` mean the requests). You can also cap object counts such as `pods`, `services`, `configmaps`, `secrets`, `persistentvolumeclaims` and any `count/<resource>.<group>` like `count/deployments.apps`.

```bash
k -n dev create quota team-q --hard=requests.cpu=2,requests.memory=2Gi,limits.cpu=4,limits.memory=4Gi,pods=10
k -n dev describe quota team-q       # Used against Hard
k -n dev get quota team-q -o jsonpath='{.status.used}'
```

```
Resource         Used   Hard
--------         ----   ----
limits.cpu       1      4
pods             3      10
requests.cpu     600m   2
```

Worked example: `team-q` allows `requests.cpu` 2 and a Deployment asks for 4 replicas at 600m each. Three fit (1800m used, 200m left), the fourth does not.

```bash
k -n dev get deploy web
k -n dev describe rs -l app=web | grep -A2 FailedCreate
```

```text
NAME   READY   UP-TO-DATE   AVAILABLE
web    3/4     3            3
Warning  FailedCreate  replicaset-controller  Error creating: pods "web-5d8-x7" is forbidden: exceeded quota: team-q, requested: requests.cpu=600m, used: requests.cpu=1800m, limited: requests.cpu=2
```

The Deployment object was accepted; the ReplicaSet could not create the fourth Pod. Fix by lowering requests, raising the quota or scaling down, then verify `describe quota` Used against Hard.

The quota is checked when an object is created. A request that would push `used` over `hard` is refused with `exceeded quota: team-q, requested: ..., used: ..., limited: ...`. Existing Pods are never killed when a quota is lowered. If a quota tracks CPU or memory, every new Pod must state that resource (a request for `requests.*`, a limit for `limits.*`), or it is refused with `must specify ...`. A LimitRange with defaults is the usual companion that makes this painless. Succeeded and Failed Pods stop counting toward compute.

### Exam traps

- The scheduler uses requests only; `kubectl top` usage and limits do not influence placement.
- Setting only limits gives Guaranteed (requests copy limits). Setting only requests gives Burstable and no cap.
- Guaranteed needs both CPU and memory, on every container including init containers.
- `Mi` is not `M`, `m` on memory is milli-bytes, and `cpu: 500` is 500 cores.
- OOMKilled is memory only. CPU overuse throttles and never restarts.
- A LimitRange does not change running Pods, and a quota does not evict them.
- A Deployment blocked by quota or LimitRange has no Pods and no Pod events: read the ReplicaSet.
- Quota on CPU or memory plus a Pod with no requests means refusal, unless a LimitRange default supplies them.
- The QoS class is fixed at creation. To change it, change the controller's template so that new Pods replace the old ones.
- Read the namespace in the task. Quota and LimitRange are per namespace.

### Do it fast

```bash
k -n NS set resources deploy/NAME -c=CTR --requests=cpu=100m,memory=64Mi --limits=cpu=200m,memory=128Mi
k -n NS create quota NAME --hard=requests.cpu=1,requests.memory=1Gi,pods=5
k -n NS describe quota
k -n NS describe limitrange
k -n NS get pod NAME -o jsonpath='{.status.qosClass}'
k -n NS get pod NAME -o jsonpath='{.status.containerStatuses[0].lastState.terminated.reason}'
k -n NS describe rs -l app=NAME     # why no Pods were created
k describe node NODE                # Allocatable and Allocated resources
k top pod -n NS --containers
```

For LimitRange, copy the example from the docs and edit it. The doc pages to search are "Resource Management for Pods and Containers", "Limit Ranges" and "Resource Quotas"; `k explain limitrange.spec.limits` lists the field names.
