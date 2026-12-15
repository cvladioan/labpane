### Why a highly available control plane

One control plane node is one failure away from an outage you cannot fix with kubectl. While it is down, existing Pods keep running (the kubelets and the container runtime do not need the API for that), but nothing can be created, scaled, healed or rescheduled, and no new node can join. High availability (HA) means running **several control plane nodes** so that losing one costs you nothing visible.

The control plane components behave very differently, and that decides the design:

- **kube-apiserver** is stateless. Every instance serves the same data from etcd, so you run several side by side (active-active) and spread clients over them.
- **kube-scheduler** and **kube-controller-manager** must not act twice on the same object. Each instance runs, but only one is the active **leader**; the others wait as standbys.
- **etcd** is a replicated database with a consensus protocol, and it has the strictest rules (quorum, below).

A lab or exam cluster usually has one control plane. The HA topic is about knowing the design, the numbers and the kubeadm flags, plus reading the HA settings on a live cluster.

### Stacked and external etcd

kubeadm supports two topologies.

**Stacked etcd** (the default): on every control plane node, etcd runs as a static Pod next to the API server, scheduler and controller-manager. Each API server talks to its own local etcd on `https://127.0.0.1:2379`. Three control plane nodes give you three API servers and three etcd members. It needs the fewest machines and is simple to bootstrap, but the two roles fail together: losing a node loses one API server *and* one etcd member.

**External etcd**: etcd runs as its own cluster on separate hosts. The control plane nodes only run Kubernetes components, and every API server is given the full list of etcd endpoints plus client certificates. You need roughly twice as many machines, but a lost control plane node no longer touches the data store, and etcd can be sized and backed up separately. In `ClusterConfiguration` this is the `etcd.external` block: `endpoints`, `caFile`, `certFile`, `keyFile`. The default `etcd.local` means stacked.

```text
  stacked                               external
  cp1: apiserver + etcd                 cp1: apiserver  \
  cp2: apiserver + etcd                 cp2: apiserver   >--> etcd1, etcd2, etcd3
  cp3: apiserver + etcd                 cp3: apiserver  /     (own hosts)
  lose a node = lose both roles         lose a node = lose only an API server
```

Ports to remember: etcd **2379** for clients (the API server) and **2380** for peer traffic between members; the API server on **6443**.

### Quorum and failure tolerance

etcd uses the Raft consensus algorithm. A write is accepted only when a majority of members have stored it. The majority, called **quorum**, is `floor(n/2) + 1` for `n` members. A cluster that loses quorum stops accepting writes (and the API server then fails most requests) until enough members return.

| Members | Quorum | Failures tolerated |
|---------|--------|--------------------|
| 1 | 1 | 0 |
| 2 | 2 | 0 |
| 3 | 2 | 1 |
| 4 | 3 | 1 |
| 5 | 3 | 2 |
| 6 | 4 | 2 |
| 7 | 4 | 3 |

Read the table for the two rules the exam loves. First, **use an odd number**: 4 members tolerate no more failures than 3, and 6 no more than 5, so the extra member adds cost and write latency with no safety. Second, **two members are worse than one**: either one failing breaks quorum, so you have doubled the chance of an outage. Tolerance is `n - quorum`. More members also make every write slower, so 3 or 5 is the normal choice; the members should sit on a fast, low-latency network.

**Worked example.** You run 5 members and 2 of them fail: quorum is 3, 3 are alive, so the cluster still writes. A third failure leaves 2 alive, below quorum, and writes stop. If you grow from 5 to 6 members, quorum becomes 4, and you still tolerate only 2 failures: the sixth member bought nothing.

With stacked etcd, "three control plane nodes" is the smallest HA setup and survives the loss of any one node.

### The load balancer and --control-plane-endpoint

Several API servers need **one stable address** that kubelets, kube-proxy, controller-manager, scheduler, admin kubeconfigs and joining nodes all use. That address is a load balancer (or a virtual IP) in front of port 6443 of every API server. Typical choices are HAProxy (spreads traffic) with keepalived (moves a virtual IP between hosts using VRRP), kube-vip (a VIP and balancer that can run as a static Pod on the control plane nodes), or any cloud or hardware L4 balancer. Use a **TCP (layer 4) pass-through**: clients verify the API server's own serving certificate, so the balancer must not terminate TLS. It must also **health-check** every backend on 6443 (a TCP connect, or better an HTTPS probe of `/readyz`), otherwise it keeps sending clients to a dead node.

You tell kubeadm about the address at install time with `--control-plane-endpoint`, written `host:port`, preferably a DNS name so the IP can change later:

```bash
kubeadm init --control-plane-endpoint "k8s-api.example.internal:6443" \
  --upload-certs --pod-network-cidr 10.244.0.0/16
```

This value ends up in three places: as `controlPlaneEndpoint` in the `ClusterConfiguration` (ConfigMap `kubeadm-config`), as the `server:` URL in the generated `admin.conf` and `kubelet.conf` (the scheduler and controller-manager kubeconfigs point at the API server on their own node instead), and as a name in the API server certificate's SANs, so TLS verifies when clients connect through the balancer. Set it at `init` time: retrofitting it on a running single-node cluster is painful. The same result in a config file:

```yaml
apiVersion: kubeadm.k8s.io/v1beta4
kind: ClusterConfiguration
kubernetesVersion: v1.37.0
controlPlaneEndpoint: "k8s-api.example.internal:6443"
networking:
  podSubnet: 10.244.0.0/16
  serviceSubnet: 10.96.0.0/16
```

Extra names or IPs for the certificate go under `apiServer.certSANs`. Each node's own address is set with `--apiserver-advertise-address`; that is different from the shared endpoint.

### Building it with kubeadm

First control plane node: `kubeadm init` with the endpoint and `--upload-certs`. The flag encrypts the shared control plane certificates and keys (cluster CA, service account keys, front-proxy CA, and the etcd CA for stacked etcd) and stores them in the Secret `kubeadm-certs` in `kube-system`. The output prints a **certificate key**, the decryption key, and a join command. The Secret is deleted automatically after **two hours**; the bootstrap token lasts **24 hours**.

Every additional control plane node runs the join command with two extra flags:

```bash
kubeadm join k8s-api.example.internal:6443 --token abcdef.0123456789abcdef \
  --discovery-token-ca-cert-hash sha256:<hash> \
  --control-plane --certificate-key <key>
```

`--control-plane` makes the node run control plane static Pods and (with stacked etcd) join the etcd cluster as a new member; `--certificate-key` lets it download and decrypt the certificates. Workers join with the same command without those two flags. In a `JoinConfiguration` file the same switch is the `controlPlane` section, which holds the `certificateKey` and the node's own `localAPIEndpoint`:

```yaml
apiVersion: kubeadm.k8s.io/v1beta4
kind: JoinConfiguration
discovery:
  bootstrapToken:
    apiServerEndpoint: k8s-api.example.internal:6443
    token: abcdef.0123456789abcdef
    caCertHashes: ["sha256:<hash>"]
controlPlane:
  certificateKey: <key>
  localAPIEndpoint:
    advertiseAddress: 10.0.0.12
```

A token older than 24 hours fails at discovery with a message about a missing JWS signature or an unknown token; an expired Secret fails later with `Secret "kubeadm-certs" was not found`. Regenerate both on an existing control plane node:

```bash
kubeadm init phase upload-certs --upload-certs     # prints a new certificate key
kubeadm token create --print-join-command          # prints a fresh join line
```

Without `--upload-certs` you copy the shared files under `/etc/kubernetes/pki` by hand. Join one node at a time and wait for etcd to settle, because every join changes the quorum arithmetic.

### Replacing and removing a control plane node

A dead or retired node leaves two traces that nobody cleans up for you: its Node object, and with stacked etcd its **etcd member**. The member still counts toward quorum, so leaving it makes the next failure more dangerous. The cleanup runs from a healthy control plane node:

```bash
k delete node cp2
etcdctl member list -w table --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key
etcdctl member remove <MEMBER-ID> --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key
```

`member remove` takes the hexadecimal ID from the first column of `member list`. To **retire a healthy node**, take it out of the load balancer, `kubectl drain` it, run `kubeadm reset` on it (which also tries to remove its etcd member), then delete the Node object and confirm the member list shrank. To **replace** a node, finish that cleanup, upload the certificates again (`kubeadm init phase upload-certs --upload-certs`), and join the new machine with `--control-plane --certificate-key`. Clean up first: adding a node while a dead member still exists makes the cluster need more live members for the same quorum.

### Leader election and what keeps working

The scheduler and controller-manager use **leader election** (`--leader-elect=true`, the kubeadm default). The instances compete for a **Lease** object in `kube-system`, named `kube-scheduler` and `kube-controller-manager`. The holder writes its identity into `spec.holderIdentity` (hostname plus a random suffix) and renews `renewTime` every couple of seconds. Defaults: lease duration 15 s, renew deadline 10 s, retry period 2 s. If the leader dies, a standby takes over after the lease expires, within roughly 15 to 20 seconds. `leaseTransitions` counts the hand-overs. The API servers are not elected, but each keeps an identity Lease named `apiserver-<hash>`. Taking part needs permission: if a component's log says it is `forbidden` to get or update `leases` in `kube-system`, the cause is RBAC; if it says `connection refused`, the cause is the address or port in its kubeconfig. A standby that merely logs that it is attempting to acquire the lease is healthy.

With three stacked control planes and one node lost: the load balancer drops the dead backend, the two remaining API servers carry on, etcd has 2 of 3 members and keeps quorum, the scheduler and controller-manager leaders move if the dead node held them, and running Pods were never affected. Lose two nodes and etcd loses quorum: the API becomes read-failing or write-failing, but running workloads still serve traffic.

### Looking at it on a live cluster

```bash
k -n kube-system get lease
k -n kube-system get lease kube-scheduler -o yaml          # holderIdentity, renewTime
k -n kube-system get cm kubeadm-config -o yaml             # controlPlaneEndpoint, etcd.local
k get nodes -l node-role.kubernetes.io/control-plane
k -n default get endpointslice kubernetes                   # one address per API server
k -n kube-system get pods -l component=etcd -o wide
grep server: /etc/kubernetes/kubelet.conf
```

Etcd members: on a control plane node, `etcdctl --endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key member list -w table`. This lab cluster has one control plane, so you see one Lease holder, one etcd member and a quorum of 1.

### Exam traps

- Even member counts: 4 tolerates 1 failure, the same as 3. Two members tolerate none.
- `--control-plane-endpoint` is `host:port` and belongs to `init`; `--apiserver-advertise-address` is the node's own address.
- The balancer must pass TLS through; terminating it breaks certificate verification.
- Forgetting `--control-plane` makes the new node a worker; forgetting `--certificate-key` makes the control plane join fail.
- Expired token (24 h) and expired `kubeadm-certs` (2 h) are different things with different fixes.
- Stacked etcd does not make the API servers share state through the balancer: they share etcd.
- Leader election means standby schedulers are idle by design, not broken.
- Removing a node without deleting its etcd member leaves a dead member counted in the quorum.

### Do it fast

```bash
kubeadm init --control-plane-endpoint "LB:6443" --upload-certs
kubeadm init phase upload-certs --upload-certs
kubeadm token create --print-join-command
kubeadm join LB:6443 --token T --discovery-token-ca-cert-hash sha256:H --control-plane --certificate-key K
k -n kube-system get lease
k -n kube-system get cm kubeadm-config -o yaml
k delete node NODE ; etcdctl member remove ID      # replace or retire a node
```

Search the docs for "Creating Highly Available Clusters with kubeadm" and "Options for Highly Available Topology".
