### Three ways to autoscale

Kubernetes can adjust capacity along three different axes, and the exam expects you to keep them apart.

- **Horizontal**: change the number of Pods. This is the **HorizontalPodAutoscaler (HPA)**, built into Kubernetes, and it is the one you must be able to create under time pressure.
- **Vertical**: change the CPU and memory requests of the Pods. This is the **VerticalPodAutoscaler (VPA)**, an add-on that is not part of a default cluster. Its building block, resizing a running Pod in place, is part of core Kubernetes.
- **Cluster**: change the number of nodes. This is the **Cluster Autoscaler**, which talks to a cloud or infrastructure provider and is not present in a kubeadm or kind cluster.

They stack. Load rises, the HPA adds Pods, some Pods cannot be scheduled (`Pending`, event `FailedScheduling`), and a cluster autoscaler reacts to those Pending Pods by adding a node. In this module the HPA is the main subject; VPA and the Cluster Autoscaler are concepts you should be able to place.

### How metrics-server feeds the HPA

The HPA is a control loop inside `kube-controller-manager`. About every 15 seconds it reads the current metric for the target's Pods, compares it with the goal, and writes a new `replicas` value through the target's **scale subresource**. Anything with a scale subresource can be a target: Deployment, ReplicaSet, StatefulSet. A DaemonSet or a Job cannot.

Where do CPU and memory numbers come from? From the **Metrics API** (`metrics.k8s.io`), which is served by **metrics-server**, an add-on running as a normal Deployment (usually in `kube-system`). The chain:

1. The kubelet on each node knows the usage of every container it runs.
2. metrics-server scrapes every kubelet (default every 15 seconds) and keeps only the latest sample in memory. It stores no history and is not a monitoring system.
3. metrics-server registers itself as an aggregated API through the APIService `v1beta1.metrics.k8s.io`. Requests for that API group go to the API server first and are proxied to the metrics-server Service.
4. The HPA controller, and `kubectl top`, query that API.

So if `kubectl top pods` says `error: Metrics API not available`, the HPA is blind too. Check the APIService (`k get apiservice v1beta1.metrics.k8s.io` must show `AVAILABLE True`), then the metrics-server Pod and its logs. A brand-new Pod has no sample for the first minute or so; `error: Metrics not available for pod ...` there just means wait.

```bash
k top nodes
k top pods -n shop --sort-by=cpu
k top pods -n shop --containers
```

`top` shows live usage, not requests or limits. CPU is in millicores (`250m`), memory in `Mi`.

Metrics other than CPU and memory (requests per second, queue length) need a different adapter that serves `custom.metrics.k8s.io` or `external.metrics.k8s.io`. The HPA metric types map to them: `Resource` and `ContainerResource` use metrics-server, `Pods` and `Object` use custom metrics, `External` uses external metrics.

### Creating an HPA

The fastest route is the imperative command. Add `--dry-run=client -o yaml` when you need to edit before applying.

```bash
k autoscale deployment web --min=2 --max=8 --cpu=60% -n shop
k autoscale deployment web --min=2 --max=8 --cpu=500m --memory=300Mi -n shop
k autoscale deployment web --max=5 -n shop --dry-run=client -o yaml
```

`--max` is required. `--cpu=60%` means a utilization target (a percentage of the Pod's CPU **request**); a plain quantity like `500m` means an average value per Pod. The older `--cpu-percent=60` still works but is deprecated. With no `--min` the minimum is 1. If you give no metric at all, the API server defaults the HPA to 80% CPU utilization.

The object is `autoscaling/v2`. A manifest with a behavior block:

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: web
  namespace: shop
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: web
  minReplicas: 2
  maxReplicas: 8
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 60
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 120
      policies:
      - type: Pods
        value: 1
        periodSeconds: 60
```

The HPA lives in the same namespace as its target. Read it with `k get hpa` (columns `REFERENCE`, `TARGETS`, `MINPODS`, `MAXPODS`, `REPLICAS`) and `k describe hpa`, which shows the conditions and events. A healthy line looks like `cpu: 8%/60%`: current over target.

### The requests rule and the scaling formula

**Utilization is measured against requests.** `averageUtilization: 60` means usage is 60% of the Pod's requested CPU, summed over its containers. If a container has no CPU request, the HPA cannot compute a percentage. `TARGETS` then shows `cpu: <unknown>/60%`, the HPA reports `ScalingActive` as False, and `describe` shows an event such as `FailedGetResourceMetric ... missing request for cpu in container sidecar of Pod ...`. One container without a request in a multi-container Pod is enough. The fixes are to add requests, or to target only one container with a `ContainerResource` metric. An `averageValue` target on CPU does not divide by requests, but the exam trap is almost always the utilization form.

The formula the controller uses:

```
desiredReplicas = ceil( currentReplicas * currentMetric / targetMetric )
```

Four Pods at 90% CPU with a 60% target give `ceil(4 * 90 / 60) = 6`. If the ratio is within 10% of 1.0 (the default tolerance) nothing changes, which prevents jitter. With several metrics the HPA computes each one and takes the **highest** result. The answer is then clamped between `minReplicas` and `maxReplicas`. Pods that are not Ready or are still starting are handled cautiously so that a cold start does not trigger a runaway scale-up.

### Behavior: pace and stabilization

Without a `behavior` block the defaults are: scale up immediately (stabilization window 0) by up to 100% of the current Pods or 4 Pods, whichever is larger, every 15 seconds; scale down only after a **300 second stabilization window**, by at most 100% every 15 seconds.

The stabilization window means the HPA looks at its recommendations over that window and acts on the safest one (for scale-down, the highest recommended count). That is why a Deployment does not shrink the moment load drops. You change this per direction under `spec.behavior.scaleUp` and `spec.behavior.scaleDown`:

- `stabilizationWindowSeconds`: how far back to look.
- `policies`: a list of `type: Pods` or `type: Percent`, with a `value` and a `periodSeconds` (the window in which that many may change).
- `selectPolicy`: `Max` (default, the policy allowing the biggest change), `Min`, or `Disabled`, which turns that direction off completely.

### Manual scaling versus the HPA

Once an HPA owns a Deployment, the HPA is the authority on `spec.replicas`. If you run `k scale deploy web --replicas=1`, the next HPA sync computes the desired count again and overwrites you. To change the floor, edit the HPA's `minReplicas`, not the Deployment. The same trap hides in GitOps and CI: a manifest that keeps `replicas: 2` and is re-applied on every release resets the count each time. Leave `replicas` out of a manifest whose Deployment is autoscaled.

Scaling the target to 0 switches autoscaling off for it (the HPA reports `ScalingDisabled`). To stop autoscaling for good, delete the HPA. Two HPAs aimed at the same workload are an error: both report `AmbiguousSelector` and neither scales.

### VPA, in-place resize and the Cluster Autoscaler

The **VerticalPodAutoscaler** is installed from the kubernetes/autoscaler project and brings a CRD (`autoscaling.k8s.io/v1`, kind `VerticalPodAutoscaler`) and three components: a recommender, an updater and an admission controller. It watches usage and proposes better **requests**. Its `updatePolicy.updateMode` decides what happens with them: `Off` only records recommendations, `Initial` applies them to Pods when they are created, `Recreate` evicts running Pods so the replacements get new values, and `Auto` lets VPA pick the mechanism (classically that means eviction). Do not let an HPA and a VPA both act on the same CPU or memory metric.

**In-place Pod resize** removes the need to recreate a Pod to change its CPU or memory. It was beta and on by default from 1.33 and is GA in 1.35, so it works in v1.37. You patch the Pod's `resize` subresource:

```bash
k patch pod api-0 -n shop --subresource resize \
  -p '{"spec":{"containers":[{"name":"app","resources":{"requests":{"cpu":"500m"},"limits":{"cpu":"500m"}}}]}}'
```

Each container can declare how it wants to be resized:

```yaml
    resizePolicy:
    - resourceName: cpu
      restartPolicy: NotRequired
    - resourceName: memory
      restartPolicy: RestartContainer
```

`NotRequired` (the default) applies the change to the running container; `RestartContainer` restarts that container to apply it. Rules to remember: only CPU and memory can be resized, the Pod's QoS class cannot change (a Guaranteed Pod must keep requests equal to limits), requests and limits cannot be removed, and a plain `kubectl patch` without `--subresource resize` is rejected because those fields are otherwise immutable on a Pod. Follow progress in `status.containerStatuses[].resources` (what is applied) and the Pod conditions `PodResizeInProgress` and `PodResizePending` (reason `Deferred` when the node lacks free room for now, `Infeasible` when it never will). Editing a Deployment's template resources still triggers a normal rolling update; the resize subresource is for individual Pods.

The **Cluster Autoscaler** adds nodes when Pods are unschedulable and removes nodes that stay underused. kubeadm and kind clusters have none, so on the exam it is a question of concepts only.

### Exam traps

- `<unknown>` in `TARGETS` right after creation is normal for up to a minute. If it stays, look for missing requests or a metrics-server problem.
- Creating an HPA for a Deployment without CPU requests, then wondering why a utilization target never works.
- Forgetting `-n`: the HPA, its target and `kubectl top pods` are all namespaced.
- Scaling a Deployment by hand while an HPA targets it, and the number snapping back.
- Reading `80%/50%` backwards: current is on the left, target on the right.
- Expecting the HPA to scale down quickly; the default window is 5 minutes.
- Targeting a DaemonSet, or a name with a typo: the HPA reports `FailedGetScale` and does nothing.
- Resizing a Pod with a normal patch instead of `--subresource resize`.

### Do it fast

```bash
k autoscale deploy NAME --min=2 --max=10 --cpu=70% -n NS
k autoscale deploy NAME --max=5 --dry-run=client -o yaml > hpa.yaml
k get hpa -n NS
k describe hpa NAME -n NS
k top pods -n NS --sort-by=cpu
k get apiservice v1beta1.metrics.k8s.io
k set resources deploy NAME -n NS --requests=cpu=100m
k patch hpa NAME -n NS -p '{"spec":{"minReplicas":3}}'
k patch pod NAME -n NS --subresource resize -p '...'
```

Docs to search: "Horizontal Pod Autoscaling", "HorizontalPodAutoscaler Walkthrough" (the `behavior` examples), "Resize CPU and Memory Resources assigned to Pods", "Resource metrics pipeline".
