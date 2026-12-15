### How the control plane judges a node

A node is healthy because its kubelet says so, over and over. The kubelet does two things on a timer. Every 10 seconds it renews a small Lease object named after the node in the `kube-node-lease` namespace. Whenever something changes (and at least every 5 minutes) it also patches the node's `status`, which holds the conditions, capacity, allocatable resources, addresses and `nodeInfo` (kubelet version, OS, container runtime version).

The node lifecycle controller inside kube-controller-manager watches those heartbeats. If a node is silent for longer than `node-monitor-grace-period` (50 seconds by default), the controller sets its `Ready` condition to `Unknown` and adds the taints `node.kubernetes.io/unreachable` (and `node.kubernetes.io/not-ready` when the kubelet itself reports `Ready=False`). Both come as `NoSchedule` and `NoExecute`. Ordinary Pods tolerate them for 300 seconds, after which they are evicted and replaced elsewhere.

So `NotReady` in `kubectl get nodes` means one of two things: the kubelet is reporting a problem (`Ready=False`), or the kubelet is not reporting at all (`Ready=Unknown`). The first is a fault you can usually read in the node's conditions. The second means you must go onto the node, because the API server has nothing more to tell you.

The standard conditions are `Ready`, `MemoryPressure`, `DiskPressure` and `PIDPressure`. A healthy node shows `Ready=True` and the three pressure conditions `False`. A CNI or cloud controller may also add `NetworkUnavailable`.

```
kubelet --(Lease every 10s, status patch on change)--> API server <--watches-- node lifecycle controller
                                                                                  |
   silent > 50s  -->  Ready=Unknown  -->  taints unreachable:NoSchedule + NoExecute  -->  Pods evicted after 300s
```

Worked example. `k get nodes` shows `cka-worker   NotReady`. `k describe node cka-worker` ends with `Kubelet stopped posting node status` (Ready is `Unknown`), so the API cannot help any more. You `ssh cka-worker`, run `systemctl status kubelet` and see `activating (auto-restart)`. `journalctl -u kubelet -n 30` shows `failed to load Kubelet config file /var/lib/kubelet/confg.yaml: no such file`. The drop-in has a one-letter typo in `--config`. You fix it, run `systemctl daemon-reload && systemctl restart kubelet`, and after about 20 seconds `k get nodes` shows `Ready`. Symptom, then service state, then first journal error, then the file named in it: that is the whole method.

### Read the node first

Always start from the API: it costs nothing and often names the problem.

```bash
kubectl get nodes -o wide
kubectl describe node cka-worker
kubectl get node cka-worker -o jsonpath='{.status.conditions[?(@.type=="Ready")].message}'
kubectl get node cka-worker -o jsonpath='{.spec.taints}'
kubectl get lease -n kube-node-lease
kubectl events --for node/cka-worker
```

`describe node` is the richest view. Read it from the bottom: **Events** at the end, then **Conditions** (status, reason and message for each), then **Taints** and **Unschedulable** near the top, then **Capacity** against **Allocatable**, then the Pods running there and the resource requests already allocated.

A `Ready` condition with status `False` carries a reason such as `KubeletNotReady` and a message. The message is gold: `container runtime is down`, `container runtime network not ready ... cni plugin not initialized`, or a PLEG error. When status is `Unknown`, the reason is `NodeStatusUnknown` with the message "Kubelet stopped posting node status." That message tells you nothing about why, so you move to the node.

The `STATUS` column also shows `SchedulingDisabled` next to `Ready` for a cordoned node. That is a scheduling choice by an admin, not a fault of the node.

### Logs: kubelet through journalctl

On a kubeadm node the kubelet is a systemd service, not a Pod, so its output lives in the journal. Connect with `ssh cka-worker` (the exam names the node), become root with `sudo -i`, and ask systemd.

```bash
systemctl status kubelet --no-pager
journalctl -u kubelet --no-pager -n 60
journalctl -u kubelet --since "10 minutes ago" -p err --no-pager
journalctl -u kubelet -f
systemctl cat kubelet
```

`systemctl status` tells you at once whether the unit is `active (running)`, `inactive (dead)`, `failed`, or flapping in `activating (auto-restart)`. The bottom lines of the status already include the last log messages. For a crash loop read the first error after "Started kubelet", not the repeated tail: a line such as `failed to load Kubelet config file ... no such file`, `unknown flag`, `unable to load client CA file` or `Unable to register node with API server` names the cause.

Two healthy-node commands help: `systemctl is-active kubelet` and, on the node itself, `curl -s localhost:10248/healthz`, which answers `ok` while the kubelet process is serving.

### The container runtime and crictl

The kubelet cannot start Pods without a CRI runtime. On our nodes that is containerd, also a systemd unit, listening on `/run/containerd/containerd.sock`. If containerd is stopped, the kubelet stays up but marks the node `Ready=False` with "container runtime is down".

```bash
systemctl status containerd --no-pager
journalctl -u containerd --no-pager -n 40
containerd config dump | head
crictl ps -a
crictl pods
crictl logs <container-id>
crictl images
```

`crictl` talks straight to the runtime, so it works even when the API server is down. It reads its endpoint from `/etc/crictl.yaml`, or from `--runtime-endpoint unix:///run/containerd/containerd.sock`. `crictl ps` lists running containers; `-a` adds exited ones, which is what you need for a crashed static Pod. `crictl pods` lists Pod sandboxes. Unlike `docker`, crictl has no `run` for everyday use: it is for inspection.

The containerd config is `/etc/containerd/config.toml`. A syntax error there stops the daemon from starting; the journal prints the line. After any edit, `systemctl restart containerd` and then check the kubelet recovers.

### Where the kubelet's configuration lives

Knowing the files is half the fix. On a kubeadm node:

- `/etc/systemd/system/kubelet.service.d/10-kubeadm.conf` is the systemd drop-in. It builds the `ExecStart` line from `--kubeconfig=/etc/kubernetes/kubelet.conf` and `--config=/var/lib/kubelet/config.yaml`, and reads extra flags from `/var/lib/kubelet/kubeadm-flags.env` and `/etc/default/kubelet`. That last file (`/etc/sysconfig/kubelet` on RPM-based systems) holds one line, `KUBELET_EXTRA_ARGS=...`, and is the place an administrator adds last-resort flags without touching the packaged drop-in.
- `/var/lib/kubelet/config.yaml` is the `KubeletConfiguration` (cgroup driver, DNS address, eviction thresholds, `maxPods`, certificate paths, `staticPodPath`).
- `/etc/kubernetes/kubelet.conf` is the kubeconfig the kubelet uses to reach the API server: its `server:` URL, the cluster CA and the client certificate (normally `/var/lib/kubelet/pki/kubelet-client-current.pem`, rotated automatically).
- `/etc/containerd/config.toml` configures the runtime.

The client certificate has a lifespan, so when the kubelet logs `Unauthorized` or an `x509` error, read its dates: `openssl x509 -in /var/lib/kubelet/pki/kubelet-client-current.pem -noout -dates`. A clock far from real time makes a valid certificate look "not yet valid" or expired, so compare it with `date` on the node. A worker's kubelet renews that file by itself; on the control plane `kubeadm certs check-expiration` lists the certificates kubeadm manages. If `kubelet.conf` names a path that does not exist, the kubelet exits at start with a "no such file" error.

Changing the unit or a drop-in needs `systemctl daemon-reload` before the restart; changing `config.yaml` or `kubelet.conf` needs only `systemctl restart kubelet`. The running configuration is visible through the API: `kubectl get --raw /api/v1/nodes/cka-worker/proxy/configz`.

```bash
systemctl daemon-reload
systemctl restart kubelet
systemctl enable --now kubelet
```

### The usual NotReady causes, in the order to check

1. The kubelet unit is stopped, disabled or masked: `systemctl enable --now kubelet` (after `unmask` if masked).
2. The kubelet starts and dies: a typo in a flag, a wrong file path in the drop-in, a bad key or value in `config.yaml`, or swap enabled while `failSwapOn` is true. The journal shows it.
3. The kubelet runs but cannot reach the API server: wrong `server:` host or port in `kubelet.conf`, a firewall, or an expired or misplaced client certificate. The log says `connection refused`, `no such host` or `x509`.
4. The runtime is down or misconfigured: `systemctl status containerd`, the wrong `--container-runtime-endpoint`.
5. The network plugin is not ready: the message mentions `cni plugin not initialized`. Check that `/etc/cni/net.d` holds a config, `/opt/cni/bin` holds the binaries, and the CNI DaemonSet Pod on that node is running.
6. Resources are exhausted: the node is up but pressure conditions are `True`.

Work top to bottom. Most exam faults sit in the first three.

### Pressure, cordons and taints

When free memory, disk or process IDs fall below the kubelet's eviction thresholds, the kubelet sets `MemoryPressure`, `DiskPressure` or `PIDPressure` to `True`. The control plane then adds the taints `node.kubernetes.io/memory-pressure`, `disk-pressure` or `pid-pressure` (`NoSchedule`), and the kubelet starts evicting Pods, BestEffort and over-request ones first. The default hard thresholds are `memory.available<100Mi`, `nodefs.available<10%`, `imagefs.available<15%` and `nodefs.inodesFree<5%`. The thresholds are the `evictionHard` map in `/var/lib/kubelet/config.yaml`: an overly strict value there, such as `memory.available: "99%"`, makes a healthy node report pressure, so read `config.yaml` (or the `configz` output) when a node shows pressure that its real usage does not explain. Find the cause on the node with `df -h`, `df -i`, `free -m` and `crictl images` (unused images are garbage collected under disk pressure).

Cordoning is the manual form of "do not schedule here":

```bash
kubectl cordon cka-worker       # spec.unschedulable=true, taint node.kubernetes.io/unschedulable:NoSchedule
kubectl uncordon cka-worker
kubectl taint node cka-worker maintenance=true:NoSchedule
kubectl taint node cka-worker maintenance-
```

A cordoned node keeps its Pods; only new ones avoid it. A node left cordoned or tainted after maintenance shows up as Pods stuck `Pending` with an event such as `0/2 nodes are available: 1 node(s) were unschedulable, 1 node(s) had untolerated taint ...` (a cordon reads `unschedulable`, a custom taint reads `had untolerated taint`). The control-plane node carries its own `NoSchedule` taint, so on a two-node cluster everything lands on the worker.

Worked example. A new Pod stays `Pending`; its event says `0/2 nodes are available: 1 node(s) were unschedulable, 1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: }`. The worker is cordoned, and the control plane is tainted by design. `k uncordon cka-worker` fixes it, and the Pod is scheduled a few seconds later. No SSH was needed, because the node was healthy; it was told not to take work.

### Exam traps

- A node that says `Ready` can still be unusable for your workload: check taints and `SchedulingDisabled`.
- `kubectl` on the node you broke does not work unless that is the control-plane node; do the API reads from the control plane and the repairs on the worker.
- Editing a drop-in without `systemctl daemon-reload` changes nothing. Editing `config.yaml` without a restart changes nothing.
- Read the first error in the journal after the service starts, not the last repeated line.
- `systemctl restart` of a failed unit may report success while the unit crash-loops: confirm with `systemctl is-active` and then the node status.
- After the fix, wait for the node: it takes several seconds to turn `Ready`. Do not declare it broken again at once.
- Do not delete the node or run `kubeadm reset` for a config problem; `kubeadm certs` and `/etc/kubernetes/pki` belong to the control plane.
- `crictl` lists containers, not Deployments; match a container to its Pod through the labels in `crictl inspect`.

### Do it fast

```bash
k get nodes -o wide
k describe node NODE | less          # Conditions, Taints, Events
ssh NODE                             # then: sudo -i
systemctl status kubelet --no-pager
journalctl -u kubelet --no-pager -n 50
systemctl cat kubelet                # which files and flags are in play
systemctl daemon-reload && systemctl restart kubelet
systemctl status containerd --no-pager
crictl ps -a
k uncordon NODE ; k taint node NODE KEY-
```

Doc pages to search: "Troubleshooting kubeadm" (kubelet flapping), "Node Status", "Node-pressure Eviction", "Debugging Kubernetes nodes with crictl", "Configure a kubelet via a config file".
