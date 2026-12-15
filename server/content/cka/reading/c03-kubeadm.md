### What kubeadm does, and kubeadm init

kubeadm is the bootstrap tool of Kubernetes. It turns a prepared Linux machine (container runtime, kubelet, kubeadm and kubectl installed, swap off, kernel settings done) into a control plane node, and it turns more machines into nodes that join that cluster. It does **not** provision machines, install a runtime, install a network plugin or manage workloads. Everything it builds is plain files and ordinary Kubernetes objects, which is why you can inspect and repair a kubeadm cluster by hand.

`kubeadm init` runs on the first control plane node. The flags you must know:

- `--pod-network-cidr`: the range Pods get addresses from (it becomes the controller manager's `--cluster-cidr`). It must match what your CNI plugin expects.
- `--apiserver-advertise-address`: the IP the API server announces and binds for the cluster. Default: the address of the default route interface.
- `--control-plane-endpoint`: a stable DNS name or load balancer address (`host:port`) for the API. Set it on the first node if you may ever add control plane nodes, because it is written into every kubeconfig and certificate and is painful to change later.
- `--service-cidr`: Service range, default `10.96.0.0/12`.
- `--kubernetes-version`: the control plane version to install; default is the kubeadm release's own version.
- `--cri-socket`: which runtime socket to use, needed only when kubeadm finds more than one (for example `unix:///var/run/containerd/containerd.sock`).
- `--node-name`, `--image-repository`, `--upload-certs`, `--ignore-preflight-errors`, `--dry-run`.
- `--config FILE`: everything above in a YAML file. Most flags cannot be mixed with `--config`; pick one style.

```bash
sudo kubeadm init \
  --pod-network-cidr=10.244.0.0/16 \
  --apiserver-advertise-address=192.168.10.11 \
  --control-plane-endpoint=cp.example.internal:6443 \
  --cri-socket=unix:///var/run/containerd/containerd.sock
```

The same as a config file (`sudo kubeadm init --config kubeadm.yaml`):

```yaml
apiVersion: kubeadm.k8s.io/v1beta4
kind: InitConfiguration
localAPIEndpoint:
  advertiseAddress: 192.168.10.11
nodeRegistration:
  criSocket: unix:///var/run/containerd/containerd.sock
---
apiVersion: kubeadm.k8s.io/v1beta4
kind: ClusterConfiguration
kubernetesVersion: v1.37.0
controlPlaneEndpoint: cp.example.internal:6443
networking:
  podSubnet: 10.244.0.0/16
  serviceSubnet: 10.96.0.0/16
```

`kubeadm config print init-defaults` prints a starting point, and `kubeadm init --dry-run` shows what would happen without changing the machine. The output ends with the commands to copy `admin.conf` to `~/.kube/config` and a ready-made `kubeadm join` line. Save that line.

### Phases and the files init writes

`kubeadm init` is a list of phases, and each can be run alone with `kubeadm init phase NAME` or skipped with `--skip-phases`. In order: `preflight` (checks), `certs` (the PKI), `kubeconfig` (admin, kubelet, controller-manager, scheduler), `etcd`, `control-plane` (static Pod manifests for the API server, controller manager and scheduler), `kubelet-start`, `wait-control-plane`, `upload-config` (the ConfigMaps), `upload-certs` (only with the flag), `mark-control-plane` (label and taint), `bootstrap-token`, `kubelet-finalize`, `addon` (CoreDNS and kube-proxy) and `show-join-command`. Print the real list for your version with `kubeadm init phase --help`.

The order matters because each phase needs what the one before it made. The kubelet cannot start static Pods without a kubeconfig and manifests, and nothing else works until the API server answers:

```text
 preflight ---> certs ---> kubeconfig ---> etcd ---> control-plane
  checks        CAs and     admin, kubelet,  etcd      apiserver, controller-
                leaf certs  scheduler, ...   manifest  manager, scheduler manifests
                                                          |
   /etc/kubernetes/pki        /etc/kubernetes/*.conf      v
                                              kubelet-start  (writes config, starts kubelet)
                                                          |
                                                          v
                                      wait-control-plane  (kubelet launches the static Pods;
                                                          |  kubeadm waits for /healthz)
                                                          v
 upload-config ---> upload-certs* ---> mark-control-plane ---> bootstrap-token
 (kubeadm-config,   (only with the      (label + NoSchedule    (token Secret, cluster-info
  kubelet-config)    flag)               taint)                 in kube-public, RBAC)
                                                          |
                                                          v
                          kubelet-finalize ---> addon (CoreDNS, kube-proxy) ---> show-join-command
```


What lands on disk:

```bash
/etc/kubernetes/manifests/    # etcd.yaml kube-apiserver.yaml kube-controller-manager.yaml kube-scheduler.yaml
/etc/kubernetes/pki/          # ca.crt, ca.key, apiserver*, front-proxy-*, sa.key, sa.pub, etcd/
/etc/kubernetes/admin.conf    # cluster-admin kubeconfig (also super-admin.conf, kubelet.conf, scheduler.conf, controller-manager.conf)
/var/lib/kubelet/config.yaml  # KubeletConfiguration (staticPodPath lives here)
/var/lib/etcd/                # etcd data
```

The control plane node gets the label `node-role.kubernetes.io/control-plane` and the taint `node-role.kubernetes.io/control-plane:NoSchedule`, so ordinary Pods avoid it.

### Joining nodes with tokens

A new node needs the API address, proof it may join (a **bootstrap token**) and a way to trust the control plane (the **CA hash**). The command is `kubeadm join ADDRESS --token TOKEN --discovery-token-ca-cert-hash sha256:HASH`.

Tokens look like `abcdef.0123456789abcdef` (6 characters, a dot, 16 characters), live as Secrets of type `bootstrap.kubernetes.io/token` named `bootstrap-token-<first part>` in `kube-system`, and expire after 24 hours by default. Produce a fresh join command at any time:

```bash
kubeadm token create --print-join-command
kubeadm token create --ttl 2h --description "rack 4 workers"
kubeadm token list
kubeadm token delete abcdef
```

`--ttl 0` makes a token that never expires, which is a standing credential: avoid it. If you only have a token, compute the hash from the CA certificate:

```bash
openssl x509 -pubkey -in /etc/kubernetes/pki/ca.crt | openssl rsa -pubin -outform der 2>/dev/null | openssl dgst -sha256 -hex | sed 's/^.* //'
```

On the join, kubeadm downloads the public `cluster-info` ConfigMap from namespace `kube-public`, checks the CA against your hash, then the kubelet uses the token to get its own client certificate (TLS bootstrap) and writes `/etc/kubernetes/kubelet.conf`. A worker shows `ROLES <none>` in `kubectl get nodes`; that is normal, and you may add `node-role.kubernetes.io/worker=` as a label if you like. Joining another control plane node adds `--control-plane --certificate-key KEY`, where the key comes from `kubeadm init phase upload-certs --upload-certs` and is valid for two hours (the full HA story is a separate module).

### Worked example: joining a worker

Task: "Add node `cka-worker2` to the cluster. The token printed by `init` is two days old." The mechanism: the joining node trusts nobody yet, so it needs two secrets. The **token** proves to the cluster that the node may join; the **CA hash** proves to the node that it is talking to the real cluster and not an impostor. A fresh token is the only thing that expires.

```text
 control plane                                          new node
 -------------                                          --------
 token Secret (kube-system)  <--- 1. GET cluster-info (kube-public, anonymous)
 cluster-info ConfigMap      ---> 2. node compares CA in it with --discovery-token-ca-cert-hash
                             <--- 3. TLS bootstrap: CSR, authenticated by the token
 CSR auto-approved           ---> 4. signed kubelet client cert -> /etc/kubernetes/kubelet.conf
 Node object registered      <--- 5. kubelet starts, node goes Ready once the CNI Pod runs
```

On the control plane, make a fresh token and get the whole command in one step:

```bash
kubeadm token list
kubeadm token create --print-join-command
```

```text
TOKEN                     TTL         EXPIRES                USAGES                   DESCRIPTION   EXTRA GROUPS
abcdef.0123456789abcdef   <invalid>   2026-12-13T09:12:44Z   authentication,signing   <none>        system:bootstrappers:kubeadm:default-node-token

kubeadm join cp.example.internal:6443 --token k7q2xz.4m8vhd0wpt3n9b1e \
        --discovery-token-ca-cert-hash sha256:5d1f0a6c9b2e47a8c3f1d8e6b09a7c42f5e3d1b8a6c40e97f2b5d3c1a8e6f094
```

The old token is `<invalid>`: it expired. If you only had a token and needed the hash, compute it with the `openssl` pipeline from above; the output is the 64 hex characters that follow `sha256:`. Now run the printed command as root on the new node (a prepared node, see the infra lesson):

```bash
sudo kubeadm join cp.example.internal:6443 --token k7q2xz.4m8vhd0wpt3n9b1e \
        --discovery-token-ca-cert-hash sha256:5d1f0a6c9b2e47a8c3f1d8e6b09a7c42f5e3d1b8a6c40e97f2b5d3c1a8e6f094
```

```text
[preflight] Running pre-flight checks
[discovery] Trying to connect to API Server "cp.example.internal:6443"
[discovery] Successfully established connection with API Server "cp.example.internal:6443"
[tls-bootstrap] Waiting for the kubelet to perform the TLS Bootstrap...
[kubelet-start] Starting the kubelet

This node has joined the cluster:
* Certificate signing request was sent to apiserver and a response was received.
* The Kubelet was informed of the new secure connection details.
```

Verify from the control plane, not from the new node (it has no admin kubeconfig):

```bash
kubectl get nodes -o wide
```

```text
NAME          STATUS     ROLES           AGE    VERSION   INTERNAL-IP
cka-cp        Ready      control-plane   2d1h   v1.37.0   192.168.10.11
cka-worker    Ready      <none>          2d1h   v1.37.0   192.168.10.12
cka-worker2   NotReady   <none>          35s    v1.37.0   192.168.10.13
```

`NotReady` for the first seconds is normal: the CNI DaemonSet Pod must start on the new node. Re-run `kubectl get nodes` until it says `Ready`, and check `kubectl -n kube-system get pods -o wide | grep cka-worker2` if it does not. If the join itself fails, the message says which side: `couldn't validate the identity of the API Server` means the hash is wrong, `token ... is invalid` or `not found` means an expired or mistyped token, and a timeout on `:6443` is a firewall or address problem.

### After init: the CNI plugin

kubeadm installs no Pod network. Right after `init`, the node is `NotReady` (the kubelet reports that the network plugin is not initialized) and the CoreDNS Pods stay `Pending`. Apply the manifest of a CNI plugin whose configuration uses the same Pod CIDR you gave to init, then watch the node turn `Ready`:

```bash
kubectl apply -f cni-manifest.yaml
kubectl get nodes
kubectl -n kube-system get pods
```

The plugin's DaemonSet writes a config file into `/etc/cni/net.d` and installs binaries in `/opt/cni/bin` on every node, so a new node becomes `Ready` only after that DaemonSet Pod runs on it. Workers can join before or after the CNI is installed.

### Static Pods and the kubelet

A **static Pod** is defined by a file on a node. The kubelet reads the directory named by `staticPodPath` in its config file (`/var/lib/kubelet/config.yaml`; kubeadm uses `/etc/kubernetes/manifests`), starts each Pod it finds, restarts it when it dies, and stops it when the file disappears. No scheduler or controller is involved, so a taint cannot keep a static Pod off its node. For each one the kubelet also creates a read-only **mirror Pod** in the API named `<pod-name>-<node-name>`, owned by the Node. Deleting the mirror does nothing lasting: remove the file instead.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: edge-cache
  namespace: web
spec:
  containers:
  - name: nginx
    image: nginx:1.27-alpine
```

Saved as `/etc/kubernetes/manifests/edge-cache.yaml` on node `cka-worker`, it runs as the Pod `web/edge-cache-cka-worker`. The namespace must already exist or the mirror Pod cannot be created (the container still runs: check `crictl ps`). A static Pod cannot use ConfigMaps, Secrets or ServiceAccounts, because it may start before an API server exists. A file with invalid content is skipped and the reason is in `journalctl -u kubelet`. Editing a control plane manifest, for example a flag of `kube-apiserver.yaml`, makes the kubelet recreate that component. During that moment `kubectl` may not answer; use `crictl ps -a` and `crictl logs` on the node.

Worked example, the exam-style form: "On `cka-worker`, create a static Pod `edge-cache` in namespace `web` running `nginx:1.27-alpine`." Create the namespace first, then write the file on the node (not through `kubectl apply`, which would create an ordinary Pod):

```bash
kubectl create ns web
ssh cka-worker
sudo grep staticPodPath /var/lib/kubelet/config.yaml     # staticPodPath: /etc/kubernetes/manifests
sudo tee /etc/kubernetes/manifests/edge-cache.yaml >/dev/null <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: edge-cache
  namespace: web
spec:
  containers:
  - name: nginx
    image: nginx:1.27-alpine
EOF
sudo crictl ps | grep edge-cache
exit
kubectl -n web get pod
```

```text
NAME                    READY   STATUS    RESTARTS   AGE
edge-cache-cka-worker   1/1     Running   0          14s
```

The `-cka-worker` suffix is your proof that the kubelet, not a controller, made it. Remove it later by deleting the file, never the mirror Pod.

### Certificates: expiry and renewal

kubeadm creates three CAs under `/etc/kubernetes/pki` (`ca`, `etcd/ca`, `front-proxy-ca`) valid 10 years, and the certificates they sign (API server, kubelet client, etcd server and peer, front-proxy client, the client certs embedded in `admin.conf`, `controller-manager.conf`, `scheduler.conf`) valid **one year**. `sa.key` and `sa.pub` are a key pair for signing ServiceAccount tokens and do not expire. The API server certificate carries SANs: the Service IP `10.96.0.1` (first address of the Service CIDR), `kubernetes.default.svc` names, the node name and the advertise address.

```bash
kubeadm certs check-expiration
kubeadm certs renew all
kubeadm certs renew apiserver
openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -enddate -ext subjectAltName
```

`check-expiration` prints one row per certificate with `EXPIRES`, `RESIDUAL TIME`, the signing `CERTIFICATE AUTHORITY` and `EXTERNALLY MANAGED`, then a second table for the CAs. Renewal reuses the existing CA and rewrites the files, and it also refreshes the certificates embedded in the `.conf` files. It does **not** renew CAs, and it does not touch the kubelet's own client certificate, which the kubelet rotates itself. Afterwards, **restart the control plane static Pods**: they only read certificates at start. The classic way is to move the manifests out of the directory, wait for the containers to stop, and move them back. Then copy the new `admin.conf` over `~/.kube/config`. A `kubeadm upgrade` also renews certificates unless you pass `--certificate-renewal=false`. Never renew certificates on the practice cluster: reading is enough.

### Cluster config in ConfigMaps, and kubeadm reset

kubeadm stores what it was told in the cluster. In `kube-system`, ConfigMap `kubeadm-config` has the key `ClusterConfiguration` (version, `networking.podSubnet`, `serviceSubnet`, `clusterName`, `controlPlaneEndpoint`) and ConfigMap `kubelet-config` has the shared KubeletConfiguration. `kubeadm certs check-expiration` and `kubeadm upgrade` read them. Read it with `kubectl -n kube-system get cm kubeadm-config -o yaml`.

`kubeadm reset` undoes what `init` or `join` did on that node: it stops the static Pods, removes the manifests, `/etc/kubernetes` files, certificates and `/var/lib/etcd`. It does not clean `/etc/cni/net.d`, iptables or IPVS rules, or your `~/.kube/config`; do that by hand. Run it on the node you remove (after `kubectl drain` and `kubectl delete node`), then `kubeadm join` can reuse the machine.

### Exam traps

- `kubeadm init` without `--pod-network-cidr` (or a matching CNI) leaves Pods without a working network; the CNI must be applied by you.
- Tokens expire after 24 hours; `kubeadm token create --print-join-command` is the answer to "the join failed with an expired token".
- `ROLES <none>` on a worker is normal.
- Deleting a mirror Pod does nothing; delete the manifest file. A changed `staticPodPath` only takes effect after a kubelet restart.
- The static Pod's mirror name has the node name appended: `edge-cache-cka-worker`.
- After `kubeadm certs renew`, nothing changes until the control plane Pods are restarted.
- `kubeadm certs renew` does not renew CAs and not the kubelet's certificate.
- Do not leave scratch files in `/etc/kubernetes/manifests`: the kubelet reads that directory and tries to run what it finds.
- `kubeadm reset` leaves CNI config and iptables behind.
- Kubeconfig paths differ: `/etc/kubernetes/admin.conf` for kubectl as admin, `/etc/kubernetes/kubelet.conf` for the kubelet.

### Do it fast

```bash
kubeadm token create --print-join-command > /opt/answers/join.txt
kubeadm token list
kubeadm certs check-expiration
kubectl -n kube-system get cm kubeadm-config -o jsonpath='{.data.ClusterConfiguration}'
grep staticPodPath /var/lib/kubelet/config.yaml
ls /etc/kubernetes/manifests
crictl ps -a
journalctl -u kubelet --no-pager -n 30
kubeadm config print init-defaults
kubeadm config images list
kubeadm token create --ttl 2h
kubeadm init phase upload-certs --upload-certs
```

On the exam search the docs for "Creating a cluster with kubeadm", "Certificate Management with kubeadm" and "Create static Pods". The kubeadm join, token and certs pages are under the "kubeadm" reference.
