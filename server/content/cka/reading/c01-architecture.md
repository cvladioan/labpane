### Two halves: control plane and nodes

A Kubernetes cluster is a set of machines split into two roles. The **control plane** stores the desired state and makes decisions. The **nodes** run your containers. In a kubeadm cluster the control plane node also runs the node agents, but it keeps the taint `node-role.kubernetes.io/control-plane:NoSchedule`, so ordinary Pods stay away from it.

Everything in Kubernetes is an object stored through one door, the API server. Components never call each other directly. They read and write objects through the API and react to changes. That single design choice explains most of what follows: to know what a component does, ask which objects it watches and which it writes.

```text
 CONTROL PLANE (cka-control-plane)                        NODE (cka-worker)
 +-------------------------------------------+           +----------------------------+
 | kube-scheduler --+                        |           | kubelet --> containerd     |
 | controller-mgr --+--> kube-apiserver --> etcd         |    |          (CRI)        |
 | kubectl ---------+     ^   (only door)   |           |    +--> CNI: Pod IPs       |
 +-------------------------|-----------------+           | kube-proxy: Service rules  |
                           +-------- watches / status ---+----------------------------+
```

Every arrow into the middle is a client of the API server; nothing talks to etcd except the API server.

### The components and their jobs

Control plane:

- **kube-apiserver**: the front door. A stateless REST server over HTTPS (port 6443 in kubeadm). It authenticates and authorizes every request, runs admission, validates the object and is the **only** component that talks to etcd. Run several for high availability.
- **etcd**: the consistent key-value store (Raft) holding all cluster state under the `/registry` prefix. Clients use port 2379, peers 2380. Lose etcd without a backup and you lose the cluster's memory.
- **kube-scheduler**: watches Pods with an empty `spec.nodeName`, filters out nodes that cannot run them, scores the rest and writes the binding. It places Pods; it never starts them.
- **kube-controller-manager**: one binary running dozens of controllers (Deployment, ReplicaSet, Node, Job, EndpointSlice, ServiceAccount, namespace cleanup and more). Each compares desired and observed state and acts.
- **cloud-controller-manager**: the cloud-specific controllers (node lifecycle against the provider, routes, `LoadBalancer` Services) split out of the main binary. A cluster on bare metal or kind runs none, which is why a `LoadBalancer` Service there stays `<pending>`.

On every node:

- **kubelet**: the node agent, a systemd service and not a Pod. It watches Pods bound to its node, asks the runtime to run them, runs probes, reports Pod and node status and renews the node's heartbeat Lease. It listens on port 10250.
- **Container runtime**: containerd or CRI-O, reached through the Container Runtime Interface over a unix socket (`/run/containerd/containerd.sock` for containerd). `crictl` talks to it directly, which works when the API server is down.
- **kube-proxy**: programs Service virtual IPs on each node (iptables by default, IPVS or nftables optionally) from Services and EndpointSlices. It does not proxy traffic itself in these modes.

Add-ons that a working cluster needs, usually run as ordinary workloads:

- **CNI plugin**: gives Pods IP addresses and routes. The runtime calls it when it creates a Pod sandbox. Without one, nodes stay NotReady and Pods stick in `ContainerCreating`. Config lives in `/etc/cni/net.d`, binaries in `/opt/cni/bin`.
- **CoreDNS**: cluster DNS, a Deployment in `kube-system` behind a Service still named `kube-dns`.

### Watches and reconcile loops

Controllers do not poll. They open a **watch**: a long-lived HTTP stream from the API server that delivers every change to the objects they care about, resumable from a `resourceVersion`. On each event a controller runs a **reconcile loop**: read desired state (`spec`), read observed state (`status` and related objects), do the smallest thing that moves one towards the other, then write status.

Loops are **level-triggered**: they act on the current difference, not on the event that announced it. So a missed event is harmless; the next pass sees the gap. This is also why deleting a Pod managed by a ReplicaSet "fixes" nothing: the loop sees one fewer Pod than `replicas` and creates another.

The scheduler and controller-manager use **leader election** through a Lease in `kube-system`, so extra copies on other control plane nodes stay on standby.

### From kubectl apply to a running container

Follow `kubectl apply -f deploy.yaml` for a Deployment of 2 replicas:

1. kubectl reads the kubeconfig (server address, credentials, current context), then sends the object over HTTPS.
2. The API server runs the **request path**: **authentication** (who are you: client certificate, token), **authorization** (may you: kubeadm sets `Node,RBAC`), **mutating admission** (defaults and injections), **schema validation**, **validating admission**, and only then it persists to **etcd**. The response returns after the write.
3. The Deployment controller sees the new Deployment on its watch and creates a ReplicaSet.
4. The ReplicaSet controller creates two Pods with no node set.
5. The scheduler sees them, picks nodes and writes the binding (`spec.nodeName`). Event: `Scheduled`.
6. The kubelet on each chosen node sees a Pod bound to it. Through the CRI it creates the sandbox (the CNI plugin assigns the IP), pulls the image, then creates and starts the containers. Events: `Pulling`, `Pulled`, `Created`, `Started`.
7. The kubelet reports status back to the API server; the Pod becomes `Running` and Ready.

```text
kubectl --> authn --> authz --> mutating --> validation --> validating --> etcd
            who?      may you?  admission    schema         admission      (persisted)
                                                                              |
   Deployment controller -> ReplicaSet controller -> Pods (no node) -> scheduler binds
                                                                              |
                          kubelet -> CRI (+ CNI) -> containers -> status written back
```

Read the failure position from the symptom. Pod absent: stop before step 4 (controller-manager). Pod `Pending` with no events: stop at step 5 (scheduler). Pod `Pending` with a `FailedScheduling` event: the scheduler ran but found no node. Pod bound but `ContainerCreating`: kubelet, runtime, CNI or image.

### Worked example: new Pods stay Pending with no events

The mechanism: a Pod that has no `spec.nodeName` and no events was never looked at by the scheduler. Pods that the scheduler rejected carry a `FailedScheduling` event, so silence points at the scheduler itself (or the controller that should have made the Pod, if there is no Pod at all). Ask the API first, then drop to the node.

Task: after a change on the control plane, Pods in namespace `shop` stay Pending. Find and fix the cause.

```bash
k -n shop get pods
 # NAME                   READY   STATUS    RESTARTS   AGE
 # cart-6d9f7b8c5-4xk2p   0/1     Pending   0          3m
k -n shop describe pod cart-6d9f7b8c5-4xk2p | grep -E '^Node:|^Events:'
 # Node:             <none>
 # Events:           <none>
k -n kube-system get pods -l component=kube-scheduler
 # NAME                               READY   STATUS             RESTARTS      AGE
 # kube-scheduler-cka-control-plane   0/1     CrashLoopBackOff   6 (45s ago)   9m
```

Pending, no node, no events, and the scheduler Pod is crash looping: the scheduler is the culprit. Its log is on the node (if kubectl were down, `crictl` would be the only way):

```bash
ssh cka-control-plane
crictl ps -a --name kube-scheduler        # newest container is Exited
crictl logs $(crictl ps -a --name kube-scheduler -q | head -1) 2>&1 | tail -3
 # Error: unknown flag: --leader-elct
cp /etc/kubernetes/manifests/kube-scheduler.yaml /root/kube-scheduler.yaml.orig   # copy OUTSIDE the directory
sed -i 's/--leader-elct/--leader-elect/' /etc/kubernetes/manifests/kube-scheduler.yaml
```

The kubelet notices the file change and recreates the Pod within seconds; nothing needs restarting. Verify with `k -n kube-system get pods -l component=kube-scheduler` (`1/1 Running`) and `k -n shop get pods` (the Pods now show a node). The scheduler is level-triggered, so the old Pending Pods are picked up without being recreated.

A Deployment with **no Pods at all** has two usual causes. Either the controller-manager is down (no ReplicaSet appears), or the ReplicaSet exists but admission rejects every Pod it creates, for example because the Pod names a ServiceAccount that does not exist or a quota is exhausted. Then `k -n shop get rs` shows `DESIRED 2 CURRENT 0`, and the reason is in `k -n shop describe rs NAME` under `Events` as `FailedCreate`. Read the ReplicaSet's events before touching any component.

### Static Pods and the kubeadm file layout

A **static Pod** is defined by a manifest file on a node, not through the API. The kubelet watches the directory named by `staticPodPath` in `/var/lib/kubelet/config.yaml` (kubeadm: `/etc/kubernetes/manifests`) and runs whatever it finds, restarting it if it dies. This is how kubeadm starts the control plane before any API server exists. The kubelet also creates a read-only **mirror Pod** in the API, named `<pod-name>-<node-name>`, so you can see it. `kubectl delete` on a mirror Pod does nothing lasting; edit or remove the file instead.

To run your own static Pod, drop a manifest into that directory on the node. The file name is free; the Pod name gets the node name appended:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: probe
  namespace: default
spec:
  containers:
  - name: probe
    image: busybox:1.37
    command: ["sleep", "3600"]
```

```bash
 # on cka-worker, as root
cat > /etc/kubernetes/manifests/probe.yaml <<'EOF'
...the manifest above...
EOF
 # back on the control plane
k get pod -n default
 # NAME                READY   STATUS    RESTARTS   AGE
 # probe-cka-worker    1/1     Running   0          12s
k get pod probe-cka-worker -o jsonpath='{.metadata.ownerReferences[0].kind}'    # Node
k delete pod probe-cka-worker                 # the API object returns within seconds
rm /etc/kubernetes/manifests/probe.yaml       # on the worker: this really removes it
```

The `Node` owner reference and the `-cka-worker` suffix tell you it is a mirror Pod. Check on the node with `ls /etc/kubernetes/manifests`. If the Pod does not appear, `journalctl -u kubelet -n 20` shows the parse error, and a `staticPodPath` that differs from the directory you wrote to is the other usual reason: `grep staticPodPath /var/lib/kubelet/config.yaml`.

Where kubeadm puts things:

```bash
/etc/kubernetes/manifests/      # etcd.yaml kube-apiserver.yaml kube-controller-manager.yaml kube-scheduler.yaml
/etc/kubernetes/pki/            # ca.crt ca.key apiserver.crt apiserver.key sa.key sa.pub front-proxy-*
/etc/kubernetes/pki/etcd/       # etcd's own CA and its server, peer and client certificates
/etc/kubernetes/admin.conf      # cluster-admin kubeconfig (also super-admin.conf)
/etc/kubernetes/kubelet.conf    # kubelet's kubeconfig
/etc/kubernetes/scheduler.conf  # kube-scheduler's kubeconfig (controller-manager.conf likewise)
/var/lib/kubelet/config.yaml    # KubeletConfiguration: staticPodPath, clientCAFile, clusterDNS
/var/lib/kubelet/kubeadm-flags.env  # extra flags the systemd drop-in passes to kubelet
/etc/systemd/system/kubelet.service.d/10-kubeadm.conf   # the drop-in
/var/lib/etcd/                  # etcd's data directory (hostPath mounted into the etcd Pod)
```

The cluster-wide kubeadm settings live in the ConfigMap `kubeadm-config` in `kube-system`. Control plane Pods carry labels `component=<name>` and `tier=control-plane`.

### Looking at a live cluster

With a working API server, ask it:

```bash
k get nodes -o wide
k -n kube-system get pods -o wide
k -n kube-system get ds,deploy
k get lease -A
k get events -A --sort-by=.metadata.creationTimestamp
k events -n shop --for pod/web          # time-sorted, filtered to one object
k events -n shop --types=Warning
k get --raw='/readyz?verbose'
```

With the API server down, go to the node: `crictl ps -a`, `crictl logs ID`, `journalctl -u kubelet`, and read the manifests. Flags of a control plane component are in its manifest, for example `--service-cluster-ip-range` in `kube-apiserver.yaml` and `--data-dir` in `etcd.yaml`.

A broken component is a mirror image of a symptom: scheduler down means new Pods `Pending` with no events; controller-manager down means Deployments create no ReplicaSets or Pods; CoreDNS with zero replicas means names fail but IPs work; a cordoned node means `SchedulingDisabled` and fewer places to land.

### Worked example: every kubectl command is refused

The mechanism: the API server is a static Pod. When its manifest is wrong, the kubelet starts a container that exits at once, or none at all. All other components then fail too, because they depend on the API, so start with the API server and work outwards. kubectl is useless until it is back; the node is not.

```bash
k get nodes
 # The connection to the server 172.18.0.2:6443 was refused - did you specify the right host or port?
ssh cka-control-plane
crictl ps -a --name kube-apiserver
 # CONTAINER      IMAGE          CREATED         STATE    NAME            ATTEMPT
 # 8c1f0a2b7d3e4  registry.k8s.io/...  40 seconds ago  Exited   kube-apiserver  5
crictl logs 8c1f0a2b7d3e4 2>&1 | tail -2
 # Error: unable to load server certificate: open /etc/kubernetes/pki/apiserver.crtt: no such file or directory
ls /etc/kubernetes/pki/apiserver.*
 # /etc/kubernetes/pki/apiserver.crt  /etc/kubernetes/pki/apiserver.key ...
sed -i 's#apiserver.crtt#apiserver.crt#' /etc/kubernetes/manifests/kube-apiserver.yaml
```

The kubelet needs up to a minute to restart the container (back-off). Verify: `k get --raw='/readyz'` prints `ok`, then `k -n kube-system get pods` shows every control plane Pod `Running`. If `crictl ps -a` lists no apiserver container at all, the manifest is not valid YAML or not a valid Pod: read `journalctl -u kubelet -n 30 --no-pager`. If the log instead mentions etcd or a connection to port 2379, check `etcd.yaml` next: `crictl ps -a --name etcd`. Compare any flag you suspect with the file it points to.

### Exam traps

- Control plane components are static Pods, not Deployments: you cannot `kubectl scale` or `rollout restart` them. Edit `/etc/kubernetes/manifests/`.
- The kubelet is a systemd unit. Use `systemctl` and `journalctl` for it, not `kubectl logs`.
- Only the API server talks to etcd. The scheduler does not write Pods onto nodes; it writes a binding and the kubelet does the rest.
- A manifest error in `/etc/kubernetes/manifests/` means the container vanishes without a message in kubectl. Look at `crictl ps -a` and the logs.
- `kubectl delete pod` on a static Pod's mirror returns immediately and the Pod reappears. The file is the source of truth.
- Never edit files in `/etc/kubernetes/pki` by hand and keep a copy before touching any manifest. Move the file out and back, do not leave `.bak` files inside the manifests directory (the kubelet may run them).
- Pending with no events points at the scheduler; Pending with `FailedScheduling` points at taints, resources or selectors.
- The Service for CoreDNS is called `kube-dns`, but the Deployment is `coredns`.

### Do it fast

```bash
k get pods -n kube-system -o wide           # component Pods and their nodes
ls /etc/kubernetes/manifests /etc/kubernetes/pki   # on the control plane node
grep -E 'cluster-ip-range|etcd-servers|tls-cert' /etc/kubernetes/manifests/kube-apiserver.yaml
grep -E 'staticPodPath|clientCAFile' /var/lib/kubelet/config.yaml
systemctl status kubelet; journalctl -u kubelet -n 50 --no-pager
systemctl restart kubelet                   # after editing /var/lib/kubelet/config.yaml
k -n kube-system get pods -l k8s-app=kube-proxy -o wide   # one kube-proxy per node
crictl ps -a; crictl logs <id>
k -n kube-system scale deploy coredns --replicas=2
k uncordon <node>
k describe pod <pod>                        # events show the stage that failed
```

Docs pages to search: "Kubernetes Components", "Static Pods", "Controlling Access to the Kubernetes API", "kubeadm implementation details" and "PKI certificates and requirements".
