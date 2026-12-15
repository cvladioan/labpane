### Two halves: control plane and nodes

A Kubernetes cluster is a set of machines split into two roles. The **control plane** stores the desired state and makes decisions. The **nodes** run your containers. In a kubeadm cluster the control plane node also runs the node agents, but it keeps the taint `node-role.kubernetes.io/control-plane:NoSchedule`, so ordinary Pods stay away from it.

Everything in Kubernetes is an object stored through one door, the API server. Components never call each other directly. They read and write objects through the API and react to changes. That single design choice explains most of what follows: to know what a component does, ask which objects it watches and which it writes.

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

Read the failure position from the symptom. Pod absent: stop before step 4 (controller-manager). Pod `Pending` with no events: stop at step 5 (scheduler). Pod `Pending` with a `FailedScheduling` event: the scheduler ran but found no node. Pod bound but `ContainerCreating`: kubelet, runtime, CNI or image.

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

Check with `ls /etc/kubernetes/manifests` on the node and `k get pod -n default` (the mirror is `probe-<node>`). Delete the file to remove the Pod.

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
