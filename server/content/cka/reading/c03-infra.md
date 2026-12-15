### The node checklist

A machine becomes a Kubernetes node only after a short list of preparations. kubeadm runs "preflight checks" for most of them and refuses to continue when one fails, so the list is also a troubleshooting map. On every node, control plane or worker, you need:

1. Two kernel modules loaded: `overlay` and `br_netfilter`.
2. Three sysctls set: bridged traffic visible to iptables, and IPv4 forwarding on.
3. Swap off (or a deliberate swap configuration).
4. A unique hostname, MAC address and `product_uuid`.
5. A container runtime installed and running, with the same cgroup driver as the kubelet.
6. The right packages (`kubelet`, `kubeadm`, `kubectl`) from the right repository.
7. The right ports reachable between nodes.

Think of the list as a pipeline that the node must pass, top to bottom, before it can join. Each stage has a typical failure message, which tells you where to look:

```text
 fresh Linux host
      |
      v
 [1 modules]  overlay, br_netfilter ........ "/proc/sys/net/bridge/bridge-nf-call-iptables does not exist"
      |
      v
 [2 sysctls]  ip_forward=1, bridge-nf=1 .... "/proc/sys/net/ipv4/ip_forward contents are not set to 1"
      |
      v
 [3 swap]     swapoff -a + fstab ........... "running with swap on is not supported"
      |
      v
 [4 runtime]  containerd running, systemd
      |        cgroup driver == kubelet's ... "container runtime is not running" / sandbox flapping
      v
 [5 packages] kubelet kubeadm kubectl, held . kubelet restart-loops until init/join (normal)
      |
      v
 [6 ports]    6443, 10250, ... reachable ... join times out: "dial tcp ...:6443: i/o timeout"
      |
      v
 kubeadm init / kubeadm join  ->  Node
```

The exam expects you to do each of these from the command line and to recognise each one when it is broken. A note about the lab: the nodes of this course are kind nodes, which are containers. Loading modules and turning swap off belong to the host kernel there, so in the labs you read configuration and write answer files; you do not run `modprobe` or `swapoff`.

### Kernel modules and sysctls

`overlay` is the filesystem driver the runtime uses to stack image layers. `br_netfilter` makes traffic crossing a Linux bridge visible to iptables, which Services and many CNI plugins rely on. Without it, traffic that stays on one node's bridge, such as a Pod calling a Service whose only endpoint runs on the same node, can skip the kube-proxy rules and fail.

```bash
sudo modprobe overlay
sudo modprobe br_netfilter
lsmod | grep -E 'overlay|br_netfilter'

cat <<EOF | sudo tee /etc/modules-load.d/k8s.conf
overlay
br_netfilter
EOF
```

`modprobe` loads the module now; the file in `/etc/modules-load.d/` loads it at every boot. You need both. The sysctls follow the same pattern: set now, persist in a drop-in file.

```bash
cat <<EOF | sudo tee /etc/sysctl.d/k8s.conf
net.bridge.bridge-nf-call-iptables  = 1
net.bridge.bridge-nf-call-ip6tables = 1
net.ipv4.ip_forward                 = 1
EOF
sudo sysctl --system
sysctl net.ipv4.ip_forward
```

`sysctl --system` reads every file under `/etc/sysctl.d/` and applies it, in file-name order: when two files set the same key, the one that sorts last wins (so a `99-hardening.conf` beats `10-k8s.conf`). The `net.bridge.*` keys only exist after `br_netfilter` is loaded, so load the module first. `net.ipv4.ip_forward = 1` lets the node route packets between Pod networks and interfaces; kubeadm's preflight fails if `/proc/sys/net/ipv4/ip_forward` is not `1`.

### Swap, node identity and the cgroup driver

**Swap.** By default the kubelet refuses to start when swap is on (`failSwapOn: true` in the KubeletConfiguration). The classic preparation is to turn it off now and keep it off:

```bash
sudo swapoff -a
sudo sed -i '/ swap / s/^/#/' /etc/fstab     # survive reboots
swapon --show                                # empty output = no swap
```

If swap returns after a reboot although `/etc/fstab` is clean, a systemd swap unit is activating it: find it with `systemctl list-units --type=swap` and stop it from returning with `systemctl mask UNIT.swap`.

The alternative is the kubelet's **NodeSwap** support: set `failSwapOn: false` and choose a `memorySwap.swapBehavior` (`NoSwap` or `LimitedSwap`) in the kubelet config. It is meant for cgroup v2 nodes. Setting `failSwapOn: false` alone lets the kubelet start but does not by itself give Pods swap; know that both settings are in `/var/lib/kubelet/config.yaml`.

**Unique identity.** Cloned VMs often share a MAC address or `product_uuid`, which confuses the network and node registration. Compare them across nodes with `ip link` (or `ifconfig -a`) and `sudo cat /sys/class/dmi/id/product_uuid`. Hostnames must be unique too, because the hostname becomes the node name; if you cannot rename a machine, `kubeadm join --node-name NAME` (or `kubeadm init --node-name`) chooses another.

**Cgroups.** The kubelet and the runtime both manage Linux cgroups and must use the same driver, either `systemd` or `cgroupfs`. On a systemd host, use `systemd`, so that one component owns the cgroup tree. Cgroup v2 is the modern default: `stat -fc %T /sys/fs/cgroup/` prints `cgroup2fs` on v2. The kubelet side is `cgroupDriver: systemd` in its config file (kubeadm sets systemd by default); the containerd side is `SystemdCgroup = true`, covered next. A mismatch leaves a node that looks fine until Pods start failing or the node becomes unstable.

**Pod capacity.** Other per-node limits live in the same file: `maxPods` (default 110) caps how many Pods the kubelet accepts, and the node reports it as `allocatable.pods`. Edit `/var/lib/kubelet/config.yaml`, then `sudo systemctl restart kubelet`; the kubelet reads the file only at start.

### Runtimes: containerd and cri-dockerd

The kubelet does not run containers itself. It speaks the **Container Runtime Interface (CRI)** over a Unix socket to a runtime, and the runtime pulls images and starts containers with a low-level runtime such as `runc`. Kubernetes removed its built-in Docker support (dockershim) in v1.24, so Docker Engine is no longer a runtime by itself.

| Runtime | CRI socket |
|---|---|
| containerd | `unix:///run/containerd/containerd.sock` |
| CRI-O | `unix:///var/run/crio/crio.sock` |
| Docker Engine via cri-dockerd | `unix:///var/run/cri-dockerd.sock` (the socket unit creates `/run/cri-dockerd.sock`, the same file) |

**cri-dockerd** is a small adapter, maintained by Mirantis, that exposes CRI in front of Docker Engine. You need it only when the node must keep using Docker as its engine. For a new cluster, containerd is the normal choice and what the lab nodes use. Installing it on a Debian-family node is a package task: download the release `.deb` from the project's GitHub page, install it, and enable the socket.

```bash
sudo dpkg -i ./cri-dockerd_*.deb               # installs cri-docker.service and cri-docker.socket
sudo systemctl enable --now cri-docker.socket   # the socket starts the service on first use
systemctl is-active cri-docker.socket cri-docker.service
sudo crictl --runtime-endpoint unix:///run/cri-dockerd.sock info
```

The socket unit listens first and starts `cri-docker.service` when something connects, so the service may show `inactive` until the first call; that is normal. When two runtimes are installed on one node, kubeadm cannot guess which you mean and stops; pass the socket yourself:

```bash
sudo kubeadm init --cri-socket unix:///var/run/cri-dockerd.sock
sudo kubeadm join ... --cri-socket unix:///var/run/cri-dockerd.sock
```

### Installing and configuring containerd

Installing from your distribution's package is the fast route. The manual route has three parts that each land in a fixed place: the containerd binaries and its systemd unit, `runc` in `/usr/local/sbin/`, and the CNI plugin binaries in `/opt/cni/bin`. Then you generate the default configuration and change one line:

```bash
sudo mkdir -p /etc/containerd
containerd config default | sudo tee /etc/containerd/config.toml
sudo sed -i 's/SystemdCgroup = false/SystemdCgroup = true/' /etc/containerd/config.toml
grep SystemdCgroup /etc/containerd/config.toml
sudo systemctl enable --now containerd
sudo systemctl restart containerd
```

The key `SystemdCgroup` sits in the options table of the `runc` runtime inside the CRI plugin section. containerd 1.x names that table `[plugins."io.containerd.grpc.v1.cri".containerd.runtimes.runc.options]`; containerd 2.x (`version = 3`, as on this course's nodes) names it `[plugins.'io.containerd.cri.v1.runtime'.containerd.runtimes.runc.options]`. Do not rely on the table name: search with `grep SystemdCgroup`. Containerd reads its file only at start, so every edit needs a `systemctl restart containerd`. Check the result with `systemctl is-active containerd` and, if it fails, `journalctl -u containerd` (a TOML syntax error is reported there).

The runtime tables are also what a **RuntimeClass** points at: its `handler` field must equal a `runtimes.NAME` table in containerd's config (`runc` here). A Pod with `runtimeClassName` naming a RuntimeClass whose handler containerd does not know stays in `ContainerCreating` with a sandbox error in its events. The `handler` of an existing RuntimeClass cannot be edited, so delete and recreate it.

### crictl and the runtime endpoint

`crictl` is the CRI command-line client. It talks to the runtime directly, which makes it the tool of choice when the API server or the kubelet is down. It reads `/etc/crictl.yaml`:

```yaml
runtime-endpoint: unix:///run/containerd/containerd.sock
image-endpoint: unix:///run/containerd/containerd.sock
timeout: 10
```

```bash
sudo crictl ps                 # running containers
sudo crictl pods               # Pod sandboxes
sudo crictl images
sudo crictl info               # runtime status and config as JSON
sudo crictl --runtime-endpoint unix:///run/cri-dockerd.sock ps   # one-off override
```

If `crictl ps` reports a connection error while `systemctl is-active containerd` says `active`, suspect the endpoint, not the runtime. The kubelet has its own idea of the socket (`--container-runtime-endpoint` in the flags kubeadm wrote to `/var/lib/kubelet/kubeadm-flags.env`, or the node annotation `kubeadm.alpha.kubernetes.io/cri-socket` that kubeadm stored); `crictl` is independent of both.

### Packages and the apt repository

Kubernetes packages come from `pkgs.k8s.io`, and there is one repository per minor version, so the version is in the URL. The legacy Google-hosted repositories are gone.

```bash
sudo mkdir -p -m 755 /etc/apt/keyrings
curl -fsSL https://pkgs.k8s.io/core:/stable:/v1.37/deb/Release.key \
  | sudo gpg --dearmor -o /etc/apt/keyrings/kubernetes-apt-keyring.gpg
echo 'deb [signed-by=/etc/apt/keyrings/kubernetes-apt-keyring.gpg] https://pkgs.k8s.io/core:/stable:/v1.37/deb/ /' \
  | sudo tee /etc/apt/sources.list.d/kubernetes.list
sudo apt-get update
sudo apt-get install -y kubelet kubeadm kubectl
sudo apt-mark hold kubelet kubeadm kubectl
sudo systemctl enable --now kubelet
```

`apt-mark hold` stops a routine `apt upgrade` from moving the cluster to a new version. Upgrades are deliberate (`kubeadm upgrade`, covered later), so you run `apt-mark unhold kubeadm`, upgrade, and hold again; `apt-mark showhold` lists what is held. Right after install the kubelet restarts in a loop because it has no configuration yet; that is normal until `kubeadm init` or `join` runs.

### Worked example: preparing a worker from scratch

Task: "Ubuntu host `node-w2` has nothing installed. Prepare it to join a v1.37 cluster; containerd is the runtime." You do it in the order of the pipeline above, and you prove each step before the next. All commands run as root (`sudo -i`).

```bash
#step1 - kernel modules, now and at boot
modprobe overlay && modprobe br_netfilter
printf 'overlay\nbr_netfilter\n' > /etc/modules-load.d/k8s.conf
lsmod | grep -E '^(overlay|br_netfilter)'

#step2 - sysctls, now and at boot
cat > /etc/sysctl.d/k8s.conf <<EOF
net.bridge.bridge-nf-call-iptables  = 1
net.bridge.bridge-nf-call-ip6tables = 1
net.ipv4.ip_forward                 = 1
EOF
sysctl --system | grep -E 'ip_forward|bridge-nf'

#step3 - swap off, now and at boot
swapoff -a
sed -i '/ swap / s/^/#/' /etc/fstab
swapon --show                       # no output

#step4 - containerd with the systemd cgroup driver
apt-get update && apt-get install -y containerd
mkdir -p /etc/containerd
containerd config default > /etc/containerd/config.toml
sed -i 's/SystemdCgroup = false/SystemdCgroup = true/' /etc/containerd/config.toml
systemctl enable containerd && systemctl restart containerd

#step5 - Kubernetes packages, pinned
apt-get install -y apt-transport-https ca-certificates curl gpg
mkdir -p -m 755 /etc/apt/keyrings
curl -fsSL https://pkgs.k8s.io/core:/stable:/v1.37/deb/Release.key | gpg --dearmor -o /etc/apt/keyrings/kubernetes-apt-keyring.gpg
echo 'deb [signed-by=/etc/apt/keyrings/kubernetes-apt-keyring.gpg] https://pkgs.k8s.io/core:/stable:/v1.37/deb/ /' > /etc/apt/sources.list.d/kubernetes.list
apt-get update
apt-get install -y kubelet kubeadm kubectl
apt-mark hold kubelet kubeadm kubectl
systemctl enable --now kubelet
```

The proof you read at the end is a short block of output:

```text
$ lsmod | grep -E '^(overlay|br_netfilter)'
br_netfilter           32768  0
overlay               212992  0
$ sysctl net.ipv4.ip_forward
net.ipv4.ip_forward = 1
$ grep SystemdCgroup /etc/containerd/config.toml
            SystemdCgroup = true
$ apt-mark showhold
kubeadm
kubectl
kubelet
$ kubeadm version -o short
v1.37.0
$ systemctl is-active containerd kubelet
active
activating
```

`kubelet` shows `activating` and restarts every few seconds: it has no config yet, and that is the expected state of a prepared node. The next command, `kubeadm join`, supplies the config.

### Worked example: a node whose kubelet will not start

Task: "Node `worker-3` was prepared by a colleague and `kubectl get nodes` shows it `NotReady`. Find and fix the cause." The mechanism is that the kubelet is the only node agent, so you go to the node and ask it directly, then check each pipeline stage it depends on.

```bash
ssh worker-3
sudo systemctl status kubelet --no-pager | head -5
sudo journalctl -u kubelet --no-pager -n 20
```

```text
kubelet.service - kubelet: The Kubernetes Node Agent
   Active: activating (auto-restart) (Result: exit-code)
...
"command failed" err="failed to run Kubelet: running with swap on is not supported, please disable swap or set --fail-swap-on flag to false"
```

The message names the cause. Fix and verify:

```bash
sudo swapoff -a
sudo sed -i '/ swap / s/^/#/' /etc/fstab
sudo systemctl restart kubelet
systemctl is-active kubelet            # active
#back on the control plane
kubectl get nodes worker-3             # Ready after a few seconds
```

If the journal instead says the runtime is down, move one stage up the pipeline: `systemctl is-active containerd`, then `sudo crictl info | head`, then the cgroup driver on both sides (`grep SystemdCgroup /etc/containerd/config.toml` against `grep cgroupDriver /var/lib/kubelet/config.yaml`).

### Ports and firewalls

Know which component listens where; this decides both firewall rules and what to test when a connection hangs.

| Where | Port | Used by |
|---|---|---|
| control plane | 6443 | Kubernetes API server (everyone) |
| control plane | 2379-2380 | etcd client and peer (API server, other etcd members) |
| control plane | 10259 | kube-scheduler (itself) |
| control plane | 10257 | kube-controller-manager (itself) |
| every node | 10250 | kubelet API (control plane, `kubectl logs/exec`) |
| every node | 10256 | kube-proxy health (itself, load balancers) |
| worker | 30000-32767 | NodePort Services (all clients) |

Your CNI plugin adds its own ports (Flannel's VXLAN uses 8472/udp). Open ports with the node's firewall tool (`ufw allow 6443/tcp`, or `firewall-cmd --permanent --add-port=6443/tcp` followed by `--reload`) and test reachability from another node with `nc -zv NODE 6443`.

### Exam traps

- Editing `config.toml` and forgetting `systemctl restart containerd`: the running daemon keeps the old settings.
- `SystemdCgroup = true` on containerd but `cgroupDriver: cgroupfs` in the kubelet config, or the reverse. Both sides must agree.
- `modprobe` without the `/etc/modules-load.d/` file, or a sysctl set with `sysctl -w` but not saved in `/etc/sysctl.d/`: it works until the next reboot.
- `br_netfilter` not loaded, so the `net.bridge.*` keys do not exist and `sysctl --system` complains.
- Swap turned off with `swapoff -a` only; the `/etc/fstab` line brings it back at boot.
- Two runtimes installed and no `--cri-socket`: kubeadm stops with an error about multiple CRI endpoints.
- A wrong endpoint in `/etc/crictl.yaml` makes a healthy containerd look dead.
- `apt-mark hold` forgotten, so a later `apt upgrade` moves a package past the cluster version.
- Memorising 10250 but not 10257 and 10259: the scheduler and controller manager ports are easy to swap.

### Do it fast

```bash
sudo modprobe overlay && sudo modprobe br_netfilter
sudo sysctl --system
swapon --show
sudo grep SystemdCgroup /etc/containerd/config.toml
sudo sed -i 's/SystemdCgroup = false/SystemdCgroup = true/' /etc/containerd/config.toml
sudo systemctl restart containerd
sudo systemctl enable --now cri-docker.socket   # only on a cri-dockerd node
systemctl is-active containerd kubelet
sudo crictl ps
sudo apt-mark hold kubelet kubeadm kubectl
```

On the exam these steps follow the "Installing kubeadm" page; search the docs for "installing kubeadm" and "container runtimes", and for "ports and protocols" when you need the port table. For the exact wording of the cri-dockerd socket and `--cri-socket`, the "container runtimes" page lists every runtime and its socket path.
