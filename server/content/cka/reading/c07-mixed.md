### Approaching an unseen task

By now you know each topic on its own, with the topic written at the top of the page. The exam gives you none of that. It hands you a paragraph, a context name and sometimes a node, and the first skill is **recognising what is being asked**. A task about "making the application reachable by name" might be a Service, an Ingress, an HTTPRoute or a CoreDNS fault. The wording tells you which, if you read it carefully.

Mixed tasks also carry several objectives at once. A typical task asks you to create an object, change another, and write a value into a file. Every sentence is usually a separate scoring check, and a half-finished task earns partial credit at best, so list the objectives before you touch the keyboard.

A working routine for any task:

1. Read the task twice and list every deliverable.
2. Switch context, and note the namespace and any node to `ssh` into.
3. Inspect the current state before changing it.
4. Make the change, preferring the shortest correct route.
5. Verify with a command that reads the result back.
6. Move on. If it fights back, flag it and return later.

### Read it twice

The first read tells you the topic. The second read is for **details**: exact names, namespaces, images, ports, numbers, file paths and words like "only", "without", "all", "at least" and "do not". Underline them on the scratch pad the exam gives you, or retype them at the top of your notes.

Typical wording traps:

- "Create a Pod in namespace `qa`": the namespace is not the default one. A Pod made in `default` earns nothing.
- "Save the names to `/opt/answers/x.txt`": the file must hold exactly what was asked, one per line, with no headers. Print it with `cat` afterwards.
- "Without recreating the Pods" or "without downtime": delete-and-apply is forbidden, so patch, scale or roll.
- "The least privilege": a Role for the one resource and verbs named, not a ClusterRole with a wildcard.
- "Expose the application": the word does not say which Service type. Look for "from outside the cluster" (NodePort or Ingress) versus "inside the cluster" (ClusterIP).
- "Use the existing ServiceAccount" or "existing PVC": the object is already there, so do not create a second one with a similar name.
- A task that gives both a name and a label: the name is the object, the label is a selector. Do not mix them up.

A worked example. The task says: "Use context `ops`. In namespace `shop`, create Deployment `web` with image `nginx:1.28-alpine` and 2 replicas, make it reachable inside the cluster as Service `web` on port 80, and write the Service's ClusterIP into `/opt/answers/web-ip.txt`." That is five deliverables: the context, the Deployment with image and replicas, the Service with name and port, and the file. The commands and read-backs:

```bash
k config use-context ops
k create deployment web -n shop --image=nginx:1.28-alpine --replicas=2
k expose deployment web -n shop --port=80
k get svc web -n shop -o jsonpath='{.spec.clusterIP}' > /opt/answers/web-ip.txt
k get deploy web -n shop ; cat /opt/answers/web-ip.txt
```

If something is truly ambiguous, such as an unnamed Service type, take the plainest reading the wording supports (inside the cluster means ClusterIP) and do not invent extras.

A second worked example, this time diagnose-then-fix. The task says: "In namespace `shop`, `http://web` times out from Pod `client`. Repair it without recreating the Pods of Deployment `web`, and prove it by saving the response to `/opt/answers/web.txt`." Read the layers from the cheap end:

```text
k -n shop get pods --show-labels      -> web Pods 1/1 Running, label app=web
k -n shop get endpointslices -l kubernetes.io/service-name=web   -> ENDPOINTS <unset>
k -n shop get svc web -o jsonpath='{.spec.selector}'              -> {"app":"webapp"}
```

The selector is wrong, so patch the Service (the Pods must stay), then read the result back from inside: `k -n shop exec client -- wget -qO- -T 3 http://web > /opt/answers/web.txt`. The clause "without recreating" told you which object to change.

### Context and namespace first

Every task starts with its own `kubectl config use-context` line, copied from the task text, because tasks run against different clusters. Running the right command in the wrong cluster is the most expensive mistake on the exam. After switching, `k config current-context` confirms it, and the first `k get ns` or `k get nodes` shows you are where you think you are.

For the namespace, put `-n NAME` on **every** command. Setting a default namespace with `k config set-context --current --namespace=NAME` is tempting but it sticks in the kubeconfig and your next task silently starts in the wrong namespace. If you do use it, reset it at the start of the next task. Remember that `-A` lists everything and is the fastest way to find an object whose namespace you do not know: `k get pods -A | grep web`.

When a task names a node (`ssh cka-worker`), anything about kubelet, containerd, static Pods or files under `/etc/kubernetes` happens **on that node**, as root through `sudo -i`. Run `kubectl` from there only if the kubeconfig exists; otherwise return to the first terminal. Leave the node with `exit` when you finish, or you will run the next task's commands in the wrong place.

### Verify before you move on

Every change gets a read-back command. This is not politeness: it is how you catch the typo that would otherwise cost you the whole task.

| You did | Read it back with |
|---|---|
| Created or changed a workload | `k -n NS get pods -o wide`, `k -n NS rollout status deploy/X` |
| Changed an image or env | `k -n NS get deploy X -o jsonpath='{.spec.template.spec.containers[*].image}'` |
| Made a Service | `k -n NS get endpointslices -l kubernetes.io/service-name=SVC` (no addresses means a selector or readiness problem) |
| Wrote RBAC | `k auth can-i get pods -n NS --as=system:serviceaccount:NS:SA` |
| Made a PVC | `k -n NS get pvc` (Bound, or Pending with WaitForFirstConsumer until a Pod uses it) |
| Edited a static Pod or kubelet | `k get pods -n kube-system`, `systemctl status kubelet`, `crictl ps` |
| Wrote an answer file | `cat /opt/answers/FILE` |

Check what the **task text** demanded rather than what you think is true: if it said replicas 3, look at 3 Ready Pods, not at a Deployment that merely says `replicas: 3`.

### Spending the two hours

You have about 120 minutes for 15 to 20 tasks, which is roughly six minutes each, but tasks are weighted differently: a 4% task should not eat 15 minutes. The weight is printed next to each task. A good rhythm:

- Do a fast pass over all tasks and solve the easy ones first (RBAC, a Deployment, a PVC, a NetworkPolicy, a label). These are most of the points.
- Flag any task where you have no plan after two minutes, and come back.
- Long troubleshooting tasks (a broken kubelet, a dead static Pod) are worth more but are open ended. Time-box them to 10 to 12 minutes.
- Keep the last 10 minutes for re-reading flagged tasks and re-verifying the earlier ones.
- Use imperative commands and `--dry-run=client -o yaml` to avoid typing manifests; copy examples from the docs only when you need a field you cannot remember, and use `k explain` first.

### Storage, workloads and cluster checklist

**Storage (10%)**
- Static binding: PV and PVC need a compatible `storageClassName` (use `""` on both for none), enough capacity, a matching access mode. A PVC asking for more than the PV offers stays Pending.
- Dynamic: a PVC with a `storageClassName` creates a PV. With `volumeBindingMode: WaitForFirstConsumer` it stays Pending until a Pod uses it, which is normal.
- Reclaim policy lives on the PV (`spec.persistentVolumeReclaimPolicy`), not on the PVC. `k patch pv NAME -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'`.
- The default class is the one with annotation `storageclass.kubernetes.io/is-default-class: "true"`.

**Workloads and scheduling (15%)**
- Deployment: `set image`, `rollout status|undo`, `scale`; autoscaling with `k autoscale deploy NAME --min=2 --max=5 --cpu=50%` (needs CPU requests on the Pods). Jobs: `k create cronjob NAME --image=IMG --schedule='*/5 * * * *' -- CMD`.
- Node maintenance: `k drain NODE --ignore-daemonsets --delete-emptydir-data`, then `k uncordon NODE`.
- ConfigMap and Secret as env (`envFrom`, `valueFrom`) or as files in a volume.
- Placement: `nodeSelector`, node affinity, taints and tolerations, resource requests and limits. A request larger than any node leaves the Pod Pending.

**Cluster architecture (25%)**
- RBAC: `create role` or `clusterrole`, `create rolebinding`, then `auth can-i`. A RoleBinding that references a ClusterRole still grants only inside its own namespace.
- Helm: `helm list -A`, `helm upgrade --install`, `helm get values`, `helm rollback`. Kustomize: `k apply -k DIR`, `k kustomize DIR` to preview.
- Certificates: `kubeadm certs check-expiration` lists expiry dates, `kubeadm certs renew all` renews them, and the control plane Pods must then restart to load them.
- kubeadm, etcd backup, upgrade and CRDs: follow the steps from their own lessons, always saving a copy before editing anything under `/etc/kubernetes`.

### Troubleshooting and networking checklist

**Troubleshooting (30%)** is the largest domain. Work from outside in: `k get nodes`, `k get pods -A`, then `k describe` for events, then `k logs` (with `--previous` after a restart). A Pod in `Pending` is a scheduling or storage story; `ImagePullBackOff` a name or tag story; `CrashLoopBackOff` a command, config or probe story; `CreateContainerConfigError` a missing ConfigMap or Secret key. A NotReady node is solved on the node: `systemctl status kubelet`, `journalctl -u kubelet --no-pager | tail`, and the kubelet config files. A control-plane component that is not running has a manifest in `/etc/kubernetes/manifests`, and `crictl ps -a` plus its logs show why. `k top pods` and `k top nodes` answer "which Pod uses most".

**Services and networking (20%)**
- Service: selector must match Pod labels, `targetPort` must match the container port, and the EndpointSlices (`k get endpointslices -l kubernetes.io/service-name=SVC`) show the truth. `k get endpoints` still works but prints a deprecation warning.
- NetworkPolicy: a Pod becomes isolated for a direction as soon as one policy selects it for that direction, and rules only add allowances. Do not forget DNS egress (port 53, UDP and TCP) when you restrict egress.
- Ingress: `ingressClassName`, host, path, `pathType`, backend Service name and port in the same namespace. Gateway API: Gateway with a listener, HTTPRoute (`apiVersion: gateway.networking.k8s.io/v1`) with `parentRefs` and `backendRefs`.
- CoreDNS: Service `kube-dns` in `kube-system`; `nslookup NAME.NS` from a Pod tests resolution; the Corefile lives in the `coredns` ConfigMap.

### Exam traps

- Wrong context or wrong namespace: the object exists, but in the place nobody scores.
- Fixing the symptom you were given and missing the second fault. Mixed tasks often hide two problems; verify the final behaviour end to end.
- A Pod that is `Running` is not necessarily `Ready`, and a Deployment that exists is not necessarily rolled out.
- Editing a live object that is immutable (Pod fields, Service `clusterIP`, selector of a Deployment, PVC storage class). Delete and recreate only if the task allows it.
- Leaving a typo in an answer file, or an extra line of explanatory text in it.
- Heading into a long fix with no escape: copy the original file (`cp x x.bak`) before editing a manifest, so you can revert.
- Spending ten minutes on a 2% task.
- Forgetting to `exit` from an `ssh` session before the next task.

### Do it fast

```bash
k config use-context NAME && k config current-context
k -n NS get all,cm,secret,pvc,ingress,netpol
k -n NS describe pod POD | tail -20
k -n NS logs POD [-c CONTAINER] [--previous]
k -n NS run NAME --image=IMG --dry-run=client -o yaml > p.yaml
k -n NS create deploy NAME --image=IMG --replicas=N
k -n NS expose deploy NAME --port=80 --target-port=8080
k -n NS get endpointslices -l kubernetes.io/service-name=SVC
k auth can-i VERB RESOURCE -n NS --as=system:serviceaccount:NS:SA
k get events -A --sort-by=.lastTimestamp | tail -20
k explain pod.spec.containers.livenessProbe
```

On the exam, search the docs for the object kind plus a verb ("PersistentVolume configure", "Network Policies", "kubeadm upgrade"). When in doubt, a ten second `k explain` beats a two minute page search.
