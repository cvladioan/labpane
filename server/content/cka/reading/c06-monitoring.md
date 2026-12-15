### Where the numbers come from

Kubernetes has no built-in dashboard of history. What it has is a small, live pipeline that answers one question: how much CPU and memory is being used right now? The chain:

1. The container runtime and the kubelet measure each container (CPU time consumed, memory working set).
2. **metrics-server**, an ordinary Deployment in `kube-system`, asks every kubelet for those numbers through the kubelet's resource metrics endpoint, by default every **15 seconds** (the `--metric-resolution` flag of metrics-server sets that interval). It keeps only the latest sample in memory.
3. It registers itself as an aggregated API through the APIService `v1beta1.metrics.k8s.io`, so the API server forwards `metrics.k8s.io` requests to it.
4. `kubectl top` and the HorizontalPodAutoscaler read that API.

Two consequences matter in practice. First, there is no history: you see "now", averaged over the last scrape window, and nothing about last night. Second, there is a lag: a Pod that started 10 seconds ago has no sample yet, so `kubectl top` answers `error: Metrics not available for pod ...`. Wait a minute and ask again. On the exam, when a task says "find the busiest Pod", start the workload first (if you must) and look at it only after a short pause.

CPU is reported in **millicores** (`250m` = a quarter of a core). Memory is the **working set** (memory in use that cannot be dropped cheaply), shown in `Mi`. It is not the sum of requests and not the limit.

```
container runtime --> kubelet --(every 15s)--> metrics-server --> APIService metrics.k8s.io --> kubectl top, HPA
                                               (latest sample only, no history)
```

Worked example. A task says: "Write the name of the Pod in namespace `shop` that uses the most memory to `/opt/answers/heavy.txt`." You run `k top pod -n shop --sort-by=memory --no-headers | awk 'NR==1{print $1}' > /opt/answers/heavy.txt`, then `cat` the file. If `top` answers `Metrics not available`, the Pods are young: wait a minute and repeat.

### kubectl top for nodes, Pods and containers

```bash
k top node
k top pod                      # current namespace only
k top pod -n shop
k top pod -A                   # all namespaces, adds a NAMESPACE column
k top pod web-7d9f -n shop --containers
```

Node output looks like this:

```
NAME                 CPU(cores)   CPU%   MEMORY(bytes)   MEMORY%
cka-control-plane    312m         15%    1021Mi          26%
cka-worker           118m         5%     640Mi           16%
```

The percentage columns compare usage with the node's **allocatable** amount, not its raw capacity. `top pod` has columns `NAME`, `CPU(cores)` and `MEMORY(bytes)`. With `--containers` you get one line per container with columns `POD`, `NAME`, `CPU(cores)` and `MEMORY(bytes)`: the way to find which container of a multi-container Pod is the heavy one, because `top pod` alone adds the containers together.

### Sorting, filtering and saving the result

`--sort-by` accepts only `cpu` or `memory` and always sorts **descending**, so the heaviest consumer comes first. Selectors work as everywhere else:

```bash
k top pod -n shop --sort-by=cpu
k top pod -A --sort-by=memory
k top pod -A -l tier=batch --sort-by=cpu
k top pod -n shop --containers --sort-by=memory
k top node --sort-by=memory
```

Exam tasks usually end with "write it to a file". Add `--no-headers` when only names or rows are wanted, and let `awk` pick a column:

```bash
k top pod -n shop --sort-by=cpu --no-headers | awk 'NR==1{print $1}' > /opt/answers/top-cpu.txt
k top node --no-headers > /opt/answers/nodes.txt
k top pod -A --no-headers --sort-by=memory | awk 'NR==1{print $1"/"$2}'
```

Without `-A` the first column is the Pod name; with `-A` it is the namespace and the name is the second column. Use `awk 'NR==1{...}'` rather than `head -1` when the pipe is part of a script that fails on broken pipes. Read the file back with `cat` before moving on.

### Requests, limits and actual usage

Three different numbers describe a container, and mixing them up is the commonest mistake:

- **Request**: what the scheduler reserves. It decides where the Pod fits. It does not change with load.
- **Limit**: the ceiling enforced at run time. Above its CPU limit a container is throttled; above its memory limit it is killed (`OOMKilled`, exit code 137).
- **Usage**: what `kubectl top` shows. It changes second by second.

A Pod can request 500m and use 3m (wasteful, and it blocks scheduling for others), or request nothing and use 900m (a noisy neighbour). `kubectl top` tells you about usage only. To see requests and limits read the spec:

```bash
k get pod -n shop -o custom-columns=NAME:.metadata.name,CPU_REQ:.spec.containers[*].resources.requests.cpu,MEM_LIM:.spec.containers[*].resources.limits.memory
```

### Capacity, allocatable and the Allocated resources block

Every node reports two sets of numbers in `status`:

- `capacity`: what the machine has (cpu, memory, ephemeral-storage, pods).
- `allocatable`: what is left for Pods after the kubelet subtracts `kube-reserved`, `system-reserved` and the hard eviction threshold.

The scheduler adds up the **requests** of the Pods on a node and compares the sum with `allocatable`. A Pod whose request does not fit stays Pending even if the node is nearly idle, because nothing looks at usage.

```bash
k describe node cka-worker
k get node cka-worker -o jsonpath='{.status.allocatable.cpu}'
k get node -o custom-columns=NAME:.metadata.name,CPU:.status.allocatable.cpu,MEM:.status.allocatable.memory,PODS:.status.allocatable.pods
```

In the `describe node` output look for `Capacity:`, `Allocatable:`, the table `Non-terminated Pods:` (per Pod requests and limits) and `Allocated resources:`:

```
Allocated resources:
  Resource           Requests     Limits
  cpu                950m (47%)   200m (10%)
  memory             290Mi (7%)   390Mi (10%)
```

The percentages are requests or limits divided by allocatable. Requests can never pass 100% for a normal node; limits can, because limits may be over-committed.

Worked example. A Pod requests `cpu: 1500m` and stays `Pending`, while `k top node` shows the worker at 5% CPU. `k describe node cka-worker` shows `Allocatable cpu: 2` and `Allocated cpu 1200m`. Free for the scheduler is 2000m minus 1200m = 800m, so the 1500m request cannot fit, however idle the node looks. The fix is a smaller request or removing another Pod, and the proof is the Pod landing on a node and getting an IP.

### Events: the cluster's short-term diary

When something goes wrong, Kubernetes components write **events**: the scheduler (`FailedScheduling`), the kubelet (`Pulling`, `Failed`, `BackOff`, `Killing`, `OOMKilling`, `Evicted`) and controllers. They are objects with a type (`Normal` or `Warning`), a reason, a message and an involved object. They expire after about an hour, so read them soon.

```bash
k describe pod web-0 -n shop             # events at the bottom
k events -n shop                          # sorted by time, oldest first
k events -n shop --types=Warning
k events -n shop --for pod/web-0
k get events -n shop --sort-by=.lastTimestamp
k get events -A --field-selector type=Warning
k get events -n shop --field-selector involvedObject.name=web-0,reason=BackOff
```

`kubectl get events` is not sorted by time unless you ask; `kubectl events` is. If `.lastTimestamp` gives odd ordering, `--sort-by=.metadata.creationTimestamp` is a fine alternative. A Pod stuck in Pending is nearly always explained by its `FailedScheduling` event (`Insufficient cpu`, `Insufficient memory`, an untolerated taint); a restarting container by `BackOff` plus `describe` showing `Last State: Terminated, Reason: OOMKilled`.

### When top fails, and what top is not

```
error: Metrics API not available
```

means the aggregated API is not answering. Check in order: `k get apiservice v1beta1.metrics.k8s.io` (must be `Available True`), `k -n kube-system get deploy metrics-server`, its Pod and `k -n kube-system logs deploy/metrics-server`. A common cause on lab clusters is the kubelet's serving certificate not being trusted, which is why metrics-server is often started with `--kubelet-insecure-tls` (this lab cluster does so). `error: Metrics not available for pod ...` just means the Pod is too young.

When metrics-server is missing or broken you can still reach the same data by hand. The aggregated API answers raw requests, and every kubelet publishes a summary of its node:

```bash
k get --raw /apis/metrics.k8s.io/v1beta1/nodes
k get --raw /apis/metrics.k8s.io/v1beta1/namespaces/shop/pods
k get --raw /api/v1/nodes/cka-worker/proxy/stats/summary
k top pod -n shop --sum        # adds a total line for the namespace
```

The raw Metrics API returns JSON with one entry per container, each with a `usage` block. The kubelet summary also reports file system use, which `top` never shows. For disk questions go onto the node and run `df -h` (and `df -i` for inodes); a Pod's `ephemeral-storage` request and limit are the only per-Pod disk numbers the scheduler knows.

metrics-server is not a monitoring system. It keeps no history, raises no alerts and knows only CPU and memory of nodes and Pods. Real clusters add **Prometheus** (scrapes `/metrics` endpoints, stores time series, evaluates alert rules), often with kube-state-metrics (object state) and node-exporter (host metrics), and Grafana for graphs. For the CKA you only need the idea, plus the fact that the HPA and `kubectl top` depend on metrics-server and nothing else.

### Exam traps

- Reading `top` as if it were requests: a Pod at 2m usage can still be what blocks the scheduler.
- Forgetting `-n` or `-A`: `k top pod` looks at the current namespace only.
- Asking `top` about a fresh Pod and concluding the metrics are broken. Wait 30 to 60 seconds.
- Assuming the first line of `--sort-by` output is the header. It is the heaviest Pod; add `--no-headers` before you pipe.
- Taking `top pod` for the heavy container of a multi-container Pod: add `--containers`.
- Writing the namespace or the Deployment name when the task wants the Pod name, or the reverse.
- Comparing node usage with capacity: percentages use allocatable.
- Using `get events` and assuming it is sorted by time.

### Do it fast

```bash
k top node
k top pod -A --sort-by=cpu --no-headers | awk 'NR==1{print $2}' > /opt/answers/x.txt
k top pod -n NS --containers
k top pod -A -l key=value --sort-by=memory
k describe node NODE | grep -A8 "Allocated resources"
k get events -n NS --sort-by=.lastTimestamp
k events -n NS --types=Warning
k get apiservice v1beta1.metrics.k8s.io
```

Docs to search: "Resource metrics pipeline", "Reserve Compute Resources for System Daemons" (allocatable), "kubectl top" in the kubectl reference, and "Events" under Debug Running Pods.
