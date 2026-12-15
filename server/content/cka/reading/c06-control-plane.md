### Think in layers: what each control-plane part does when it dies

Four processes make up the control plane on a kubeadm node: **etcd** stores the state, **kube-apiserver** is the only door to it, **kube-scheduler** picks a node for each unbound Pod, and **kube-controller-manager** runs the controllers (Deployment, ReplicaSet, Node, Endpoints and many more). All four run as static Pods, so the kubelet on the control plane node keeps them alive from the files in `/etc/kubernetes/manifests`.

Each failure has its own fingerprint. Learn them and you can name the broken part from one `kubectl get`:

- **kube-apiserver down**: every `kubectl` call fails (`connection refused`, `i/o timeout`). Pods that already run keep running, because kubelets do not need the API to keep containers alive, but nothing new can be created or changed.
- **etcd down or unreachable**: the API server process may still be up, but requests fail with timeouts or `500` errors and `/readyz` reports `etcd` failing.
- **kube-scheduler down**: new Pods stay `Pending` with `NODE <none>` and **no events at all**. If you see a `FailedScheduling` event, the scheduler is alive and has a real reason (taint, resources, affinity), which is a different lesson.
- **kube-controller-manager down**: `kubectl create deployment` succeeds, but the Deployment shows `0/3` and `kubectl get rs` is empty, or a ReplicaSet exists with no Pods. The Deployment and ReplicaSet controllers both live in the manager. Pods that already run are untouched.

```
kubectl --> kube-apiserver --> etcd              (state)
              ^   ^
 scheduler ---+   +--- controller-manager        (both only talk to the API server)
 kubelet watches /etc/kubernetes/manifests and runs all four as static Pods
```

Worked example. You create a Deployment with 2 replicas and `k get deploy` shows `0/2` for a minute. `k get rs` returns nothing. A ReplicaSet that does not exist means the Deployment controller is not running, so you check `k -n kube-system get pods` and see `kube-controller-manager-cka-control-plane` in `CrashLoopBackOff`. `logs --previous` ends with `unknown flag: --cluster-signing-cert`. You fix the flag in the manifest, wait for the Pod to be `Running`, and the ReplicaSet appears without any other action.

### First moves: read the symptom, then the Pod

When the API answers, start from the Pods of the failing part. Static Pod names end with the node name, so on the lab cluster they are `kube-apiserver-cka-control-plane`, `kube-scheduler-cka-control-plane`, `kube-controller-manager-cka-control-plane` and `etcd-cka-control-plane`.

```bash
k -n kube-system get pods -o wide
k -n kube-system describe pod kube-scheduler-cka-control-plane
k -n kube-system logs kube-scheduler-cka-control-plane
k -n kube-system logs kube-scheduler-cka-control-plane --previous
k get --raw='/readyz?verbose'
```

`describe` shows image pull failures and restart counts, `logs --previous` shows why the last container died, and `/readyz?verbose` lists each API server check. These Pods are **mirror Pods**: read-only copies the kubelet publishes. Deleting one does not stop the real container and does not fix anything; the kubelet recreates it from the file.

### When kubectl is down: crictl

With the API server dead there is no API to ask, so go to the container runtime on the node (SSH to the control plane first). `crictl` talks to containerd through `/etc/crictl.yaml`.

```bash
crictl ps -a                                   # all containers, including Exited ones
crictl ps -a --name kube-apiserver             # filter by container name
crictl ps -a --name kube-apiserver -q          # only IDs, newest first
crictl logs --tail 30 <container-id>           # why did it exit?
crictl pods --name etcd                        # pod sandboxes
crictl inspect <container-id>                  # JSON with exit code and mounts
```

Read the output like this: a component in `crictl ps -a` that shows `Exited` with a growing `ATTEMPT` number is crash-looping; read its last log lines. If the container is not listed at all, the kubelet never started it: the manifest is missing, invalid, or the image cannot be pulled (check `crictl images` and the kubelet journal). If it is `Running` but unreachable, suspect the port or the address.

The same logs exist as files, which still work when containerd is the problem: `/var/log/pods/<namespace>_<pod>_<uid>/<container>/<n>.log` and the symlinks in `/var/log/containers/`. And the kubelet itself writes the story of manifests it refused or could not run:

```bash
journalctl -u kubelet --no-pager | tail -40
journalctl -u kubelet --no-pager | grep -i -E 'manifest|static|failed'
```

### What breaks a static Pod manifest

Faults come in a few families, and each leaves a different trace:

- **Wrong image name or tag** (`kube-scheduller`, a tag that does not exist): the container never starts. `crictl ps -a` shows nothing new; the kubelet journal and, when the API works, `describe pod` show `ErrImagePull` or `ImagePullBackOff`.
- **Wrong or unknown flag, or a bad flag value** (a misspelt name, `--leader-elect=maybe`): the process starts and exits at once. `crictl logs` prints the parse error, usually `unknown flag` or `invalid argument`.
- **Wrong file path** (a certificate, key or kubeconfig that does not exist at that path, or exists on the host but is not mounted into the container): the process exits with `no such file or directory` and the path it tried.
- **Wrong port or address** (`--secure-port`, `--etcd-servers`, `--listen-client-urls`): the process runs and looks healthy but nobody can connect, or its probes fail and the kubelet keeps restarting it.
- **Invalid manifest** (bad indentation, a misspelt field such as `imagee`, a wrong type): the kubelet cannot build a valid Pod and only logs it. The container never appears in `crictl ps -a`, and the journal line names the file.

A flag added to `command:` only works for files inside the container. A manifest that points `--audit-policy-file` at a host path with no matching `volumeMounts` and `volumes` entry crashes the API server, because the file does not exist where the process looks.

### Fixing a manifest safely

The kubelet watches the manifests directory and recreates a static Pod whenever its file changes, so you do not restart the kubelet. Which directory it watches is the `staticPodPath` field of `/var/lib/kubelet/config.yaml` (kubeadm sets `/etc/kubernetes/manifests`). If that field names another directory, valid manifests are ignored without any error, and a change to it does need `systemctl restart kubelet`. Work in this order:

1. Find the evidence (logs or journal) before touching the file.
2. Keep a backup **outside** the directory: `cp /etc/kubernetes/manifests/kube-scheduler.yaml /root/`. The kubelet runs every non-hidden file in the directory, so a `.bak` copy left there becomes a second Pod definition.
3. Make the smallest edit that fits the evidence: `sed -i`, or `vi` on the real file.
4. Wait, then verify with `crictl ps` (the container is `Running` with a low `ATTEMPT`) and, once the API is back, `k -n kube-system get pods`.

```bash
cp /etc/kubernetes/manifests/kube-scheduler.yaml /root/kube-scheduler.yaml.orig
sed -i 's#kube-scheduller#kube-scheduler#' /etc/kubernetes/manifests/kube-scheduler.yaml
crictl ps --name kube-scheduler
```

Expect up to a minute for the API server to answer again after you fix its manifest. A minimal part of a healthy manifest, to compare against:

```yaml
spec:
  containers:
  - name: kube-scheduler
    image: registry.k8s.io/kube-scheduler:v1.37.0
    command:
    - kube-scheduler
    - --kubeconfig=/etc/kubernetes/scheduler.conf
    - --leader-elect=true
    volumeMounts:
    - mountPath: /etc/kubernetes/scheduler.conf
      name: kubeconfig
      readOnly: true
  hostNetwork: true
  volumes:
  - hostPath:
      path: /etc/kubernetes/scheduler.conf
      type: FileOrCreate
    name: kubeconfig
```

The flag value is the path **inside the container**; `hostPath.path` is the path on the node. They are equal in kubeadm manifests, so a typo in only one of them breaks the mount.

### etcd and certificates

etcd speaks TLS to its clients, so its own manifest names the files it needs: `--cert-file` and `--key-file` (its server pair), `--trusted-ca-file` (who may connect), `--client-cert-auth=true`, `--data-dir` (normally `/var/lib/etcd`, mounted from the host) and `--listen-client-urls`. The API server reaches it through `--etcd-servers=https://127.0.0.1:2379` plus `--etcd-cafile`, `--etcd-certfile` and `--etcd-keyfile`. A typo in any file path stops etcd or the connection to it; a wrong port in `--etcd-servers` leaves the API server running but unable to read anything, so requests time out or return 500 and `/readyz?verbose` shows the `etcd` check failing.

To ask etcd directly you must present a client certificate. On the control plane node:

```bash
etcdctl --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key endpoint health
kubeadm certs check-expiration
openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -dates
```

`endpoint health` answers `is healthy` when the cluster can commit a write. `kubeadm certs check-expiration` lists every certificate kubeadm manages with its expiry and the days left; `openssl x509 -noout -dates` reads one file. An expired API server or etcd certificate shows in the component log as an `x509` error, and the repair is renewal (`kubeadm certs renew`) followed by letting the kubelet recreate the static Pods, never an edit of the data directory. Never touch `--data-dir` contents while you hunt a certificate problem.

Worked example with the API server down. `k get nodes` answers `connection refused`. You switch to the node: `crictl ps -a --name kube-apiserver` shows `Exited` with ATTEMPT 6, `crictl logs --tail 5 <id>` says `open /etc/kubernetes/pki/apiserver.cert: no such file or directory`. `ls /etc/kubernetes/pki` shows the file is called `apiserver.crt`. You copy the manifest to `/root`, change `--tls-cert-file` back to the real name, and loop `until k get nodes; do sleep 3; done`. The fix was in the manifest, and the certificate files stayed untouched.

### Exam traps

- Fixing the symptom, not the cause: restarting the Deployment or deleting a Pod when the scheduler or controller-manager is down.
- Reading `describe pod` for a Pending Pod with no events and concluding "nothing is wrong". No events means no scheduler.
- Leaving `kube-apiserver.yaml.bak` in `/etc/kubernetes/manifests`, or editing a copy somewhere else.
- Changing files under `/etc/kubernetes/pki` when a manifest has the wrong path. Fix the path in the manifest.
- Working on the wrong node. Control-plane manifests live on the control plane node; a task about a static Pod on a worker means `ssh` to that worker.
- Declaring victory too early: the API server needs a short time to come back, and the controller-manager and scheduler need a moment to take their leader lease again.
- Assuming every fault is a static Pod. Exam tasks often break the kubelet on a worker instead, for instance `staticPodPath` in `/var/lib/kubelet/config.yaml` pointing at the wrong directory, so a manifest that is perfectly valid is never picked up. `kubectl` works only on the control plane node, so read the API from there and repair the worker over `ssh`.
- Using `kubectl` for hours while the API is down. If the first call is refused, switch to `crictl` at once.

### Do it fast

```bash
ssh controlplane
crictl ps -a | grep -E 'apiserver|scheduler|controller|etcd'
crictl logs --tail 20 $(crictl ps -a --name kube-scheduler -q | head -1)
journalctl -u kubelet --no-pager | tail -30
cp /etc/kubernetes/manifests/<file>.yaml /root/ && vi /etc/kubernetes/manifests/<file>.yaml
until kubectl get nodes; do sleep 3; done
grep staticPodPath /var/lib/kubelet/config.yaml    # worker: where does the kubelet look?
kubeadm certs check-expiration
k -n kube-system get pods
```

For the docs, search for "Troubleshooting kubeadm", "Static Pods" and "Debugging Kubernetes nodes with crictl". The reference pages for the component flags (`kube-apiserver`, `kube-scheduler`) list every valid flag.
