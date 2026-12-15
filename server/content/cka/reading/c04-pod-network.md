### The Kubernetes network model

Kubernetes does not ship a network. It states a set of rules and expects the cluster's network plugin to make them true. The rules are short:

- Every Pod gets its own IP address, unique in the cluster. The containers inside one Pod share that address and talk to each other over `localhost`.
- Any Pod can reach any other Pod directly on its Pod IP, whatever node either one runs on, **without NAT**. The destination sees the real source Pod IP.
- Agents on a node (the kubelet, system daemons) can reach every Pod on that node.

Notice what is missing: no port mapping between containers and the host, no "link" between Pods, and no rule about Services. A Service IP is a different mechanism that sits on top of this flat network, and it is handled by kube-proxy (see below). If you remember one sentence for the exam, remember this one: **Pod-to-Pod traffic is plain routing; Service traffic is routing plus a rewrite of the destination address**.

Pod IPs are not stable. A recreated Pod gets a new address, which is exactly why Services exist. Never hard-code a Pod IP into anything you want to keep.

### Pod CIDRs, veth pairs and the CNI plugin

The cluster has one big range for Pods, for example `10.244.0.0/16`. Each node is handed a slice of it and gives its Pods addresses from that slice. With the built-in node IPAM, the kube-controller-manager does the slicing (it needs `--allocate-node-cidrs=true` and `--cluster-cidr`, and cuts a /24 per node by default for IPv4) and records the result in `node.spec.podCIDR`. Some CNI plugins keep their own address bookkeeping and ignore that field, so on those clusters `podCIDR` can be empty. Do not assume.

The kubelet does not wire Pods up. The container runtime creates the Pod's network namespace, then calls the **CNI plugin** with an `ADD` request. The plugin's job is:

1. create a **veth pair**, a virtual cable with two ends: one end is moved into the Pod's namespace and named `eth0`, the other stays on the node (names like `veth3f9a1c2e`);
2. ask IPAM for an address from the node's slice and put it on `eth0`;
3. add routes: inside the Pod, a default route out through `eth0`; on the node, a route that sends the Pod's IP to its veth.

On deletion the runtime calls `DEL` and the plugin tears it down. The plugin's configuration lives in `/etc/cni/net.d/` (when several files exist the first in alphabetical order wins) and its binaries in `/opt/cni/bin/`. A node with no CNI config reports `NotReady` with a "network plugin not ready" message, and Pods on it stay in `ContainerCreating`.

### Following a packet between two nodes

Take Pod A on node 1 (`10.244.0.5`) calling Pod B on node 2 (`10.244.1.7`):

1. The packet leaves A's `eth0`, crosses the veth pair and appears on node 1.
2. Node 1 looks at its routing table. A local Pod would match a route to a local veth. Here it matches the route for node 2's slice, `10.244.1.0/24`.
3. What happens next depends on the plugin's design.
   - **Routed** (kindnet in this lab, Calico in BGP mode, cloud-native routing): node 1 forwards the unmodified packet to node 2's own IP as next hop (`10.244.1.0/24 via 172.18.0.3`). This works when the nodes share a layer-2 network or the underlay knows the routes.
   - **Overlay** (Flannel VXLAN, Calico IPIP or VXLAN, Cilium tunnel mode): node 1 wraps the whole Pod packet inside a new packet addressed from node 1 to node 2, and node 2 unwraps it. Slightly more overhead and a smaller MTU, but it works over any underlay that can carry node-to-node traffic.
4. Node 2 routes the packet to B's veth, and it arrives at B's `eth0` with the source address still `10.244.0.5`.

```text
Pod A 10.244.0.5 -- veth --[node 1]== route 10.244.1.0/24 via node 2 ==[node 2]-- veth -- Pod B 10.244.1.7
```

The reply takes the mirror path. The two practical consequences: the Pod CIDR slices must never overlap the node network or the Service CIDR, and a node with a missing route or a dead CNI agent can reach its own Pods but not others.

### Service CIDR versus Pod CIDR

A cluster has two address ranges that people constantly mix up:

| Range | Used for | Set by |
|---|---|---|
| Pod CIDR | Pod IPs, sliced per node | kube-controller-manager `--cluster-cidr` |
| Service CIDR | ClusterIPs of Services, virtual | kube-apiserver `--service-cluster-ip-range` |

No interface anywhere owns a ClusterIP. It exists only as a match in the node's packet rules. That is why you cannot `ping` a Service: nothing answers ICMP for it, even when TCP to it works fine.

On a kubeadm control plane both flags are in static Pod manifests, and the same values sit in the `kubeadm-config` ConfigMap:

```bash
grep -E 'service-cluster-ip-range|cluster-cidr' /etc/kubernetes/manifests/*.yaml
k -n kube-system get cm kubeadm-config -o yaml | grep -E 'podSubnet|serviceSubnet'
k get node -o custom-columns=NAME:.metadata.name,CIDR:.spec.podCIDR
```

The `kubernetes` Service in `default` always takes the first usable address of the Service CIDR, so `k get svc kubernetes` hints at the range even when you cannot read the manifest.

### What kube-proxy does

kube-proxy runs on every node as a DaemonSet in `kube-system`. It watches Services and EndpointSlices through the API server and programs the node's packet-handling rules so that traffic sent to `ClusterIP:port` (or a NodePort) is rewritten to one of the healthy backend Pod IPs. It handles Services only: it does not allocate Pod IPs, does not route Pod-to-Pod traffic and does not do DNS.

In the usual modes the traffic never passes through the kube-proxy process; it only keeps the kernel rules up to date. The modes:

- **iptables**: the default on Linux. Chains `KUBE-SERVICES`, then one `KUBE-SVC-*` chain per Service port that picks a backend at random, then one `KUBE-SEP-*` chain per endpoint that does the DNAT.
- **nftables**: the newer rule engine, generally available since 1.33, with the same behaviour and faster updates in big clusters.
- **ipvs**: kernel load balancer with more balancing algorithms. It is deprecated; do not pick it for new clusters.

Its configuration is the `kube-proxy` ConfigMap in `kube-system`: key `config.conf` is a `KubeProxyConfiguration` (fields such as `mode`, `bindAddress`, `clusterCIDR`) and key `kubeconfig.conf` is how it reaches the API. Changing the ConfigMap does nothing until the Pods restart:

```bash
k -n kube-system get cm kube-proxy -o jsonpath='{.data.config\.conf}' | grep -E 'mode|clusterCIDR'
k -n kube-system rollout restart ds kube-proxy
```

To see the rules it wrote, look at the node (as root, over `ssh`): `iptables-save -t nat | grep KUBE-SVC` lists the per-Service chains in iptables mode, and `nft list ruleset | grep -c KUBE` shows that something exists in nftables mode. `conntrack -L` lists the flows already translated.

If kube-proxy is down on a node, existing rules stay but changes (new Services, new endpoints) are not applied there. Typical symptom: old Services work, a brand-new Service times out on that node.

### hostNetwork and hostPort

Two settings let a Pod touch the node's network directly, and they are different things.

`hostNetwork: true` puts the Pod in the node's own network namespace. It has no veth and no Pod-CIDR address: `status.podIP` equals the node IP and every port it opens is a port on the node. Two such Pods that listen on the same port cannot share a node, and the scheduler treats a declared `containerPort` as a host port for these Pods. A hostNetwork Pod also resolves names with the node's DNS unless you set `dnsPolicy: ClusterFirstWithHostNet`.

`hostPort` keeps the normal Pod network but asks the node to forward one of its ports to the container:

```yaml
spec:
  containers:
  - name: web
    image: nginx:1.27-alpine
    ports:
    - containerPort: 80
      hostPort: 8088
```

The Pod still has its own IP. The scheduler will not place two Pods with the same hostPort and protocol on one node, so it shrinks where the Pod can go. Prefer a Service; use either setting only for node-level agents.

### Testing connectivity from a throwaway Pod

The exam way to test a path is a short-lived client, not an edit of the application. `--rm` deletes it when you leave:

```bash
k run tmp -n shop --rm -it --restart=Never --image=busybox:1.37 -- sh
wget -qO- -T 3 http://10.244.1.7 ; echo | nc -w 3 10.244.1.7 80 ; nslookup web.shop.svc   # typed inside the shell
k run tmp -n shop --rm -it --restart=Never --image=busybox:1.37 -- wget -qO- -T 3 http://10.244.1.7
k debug -n shop web-7c9d-x2 -it --image=busybox:1.37 --target=web -- sh   # ephemeral container in an existing Pod
```

Work from the inside out: Pod IP of a peer on the same node, a peer on the other node, the Service ClusterIP, then the Service name. The first step that fails tells you the layer: a failing cross-node Pod IP points at routing or the CNI, a working Pod IP with a failing ClusterIP points at kube-proxy or the Service's endpoints, and a working ClusterIP with a failing name points at DNS. To see which backends a Service really has, read its EndpointSlices: `k get endpointslices -n shop -l kubernetes.io/service-name=web` (`k get ep` still works but prints a deprecation warning). A Service with no ready backend rejects connections at once ("connection refused"), while a missing kube-proxy rule makes them hang. `kubectl debug` adds an ephemeral container that shares the Pod's network namespace, which helps when the application image has no shell.

### Commands for looking around

```bash
k get pod -A -o wide                                    # Pod IP and node of everything
k get pod -n shop -o wide --field-selector spec.nodeName=cka-worker
k exec -n shop client -- wget -qO- -T 3 http://10.244.1.7
k exec -n shop client -- cat /sys/class/net/eth0/iflink # index of the host-side veth
ip route ; ip route get 10.244.1.7                      # on a node: the slices, and the next hop for one Pod IP
ip -br addr ; ls /etc/cni/net.d ; crictl pods
```

`iflink` in the Pod equals the interface index of its veth end on the node, which you can find with `ip -o link`. On a kindnet node `ip route` shows one route per remote node slice (`10.244.1.0/24 via 172.18.0.3 dev eth0`) and one `/32` route per local Pod pointing at its veth (`10.244.0.5 dev veth3f9a1c2e`); there is no bridge in between. Always add `-T 3` (timeout) to `wget` so a blocked path fails fast instead of hanging.

### Exam traps

- A ClusterIP is not pingable and no interface owns it. A timeout to a Service says nothing about Pod-to-Pod routing.
- `hostNetwork` Pods show the node IP, so their "Pod IP" will not be in the Pod CIDR.
- Do not read the Pod CIDR from the Service range or the other way round. Two flags, two components.
- `node.spec.podCIDR` can be empty with some CNIs. Check the CNI config before concluding anything.
- Editing the `kube-proxy` ConfigMap needs a DaemonSet restart.
- The control plane node is tainted, so a test Pod you want there needs a toleration (or `nodeName`, which skips the scheduler).
- kube-proxy does not carry traffic between Pods and is not the CNI.

### Do it fast

```bash
k get node -o custom-columns=NAME:.metadata.name,CIDR:.spec.podCIDR
grep -E 'service-cluster-ip-range|cluster-cidr' /etc/kubernetes/manifests/*.yaml
k get pod -A -o wide
k -n kube-system get cm kube-proxy -o yaml
k -n kube-system rollout restart ds kube-proxy
k -n kube-system get ds,pod -l k8s-app=kube-proxy -o wide
```

Doc pages to search: "Cluster Networking", "Network Plugins", "Virtual IPs and Service Proxies" and "kube-proxy" under Reference.
