### Three plug-in points and one extension API

Kubernetes does not ship a container runtime, a Pod network or a storage backend. It defines three narrow interfaces and lets you plug in implementations, and each one sits at a different place on the node:

- **CRI** (Container Runtime Interface): the kubelet talks to a runtime such as containerd or CRI-O. This is how containers get started.
- **CNI** (Container Network Interface): the runtime calls a network plugin whenever it creates or removes a Pod sandbox. This is how a Pod gets its IP and its route.
- **CSI** (Container Storage Interface): the kubelet and a set of controllers call a storage driver to create, attach and mount volumes.

```text
kubelet --CRI--> containerd --CNI--> network plugin (IP, routes)
kubelet --CSI--> storage driver (attach, mount)        kubectl --> API server + CRDs
```

The fourth topic differs: **CustomResourceDefinitions** (CRDs) extend the *API server itself* with new object types, and an **operator** is a CRD plus a controller that acts on those objects. CNI, CSI and CRI change what a node can do; CRDs change what you can ask the cluster for.

On the exam these are small tasks: find a socket path, read a CNI file, list CSI drivers, create a CRD and an object, install an operator's manifest.

### CRI: how the kubelet reaches the runtime

The kubelet speaks gRPC to a CRI runtime over a local Unix socket. The socket is called the **runtime endpoint**. The usual values are:

| Runtime | Endpoint |
|---|---|
| containerd | `unix:///run/containerd/containerd.sock` |
| CRI-O | `unix:///var/run/crio/crio.sock` |
| Docker Engine via cri-dockerd | `unix:///run/cri-dockerd.sock` |

Docker Engine itself is not a CRI runtime. The built-in "dockershim" was removed in Kubernetes 1.24, and **cri-dockerd** is the adapter that gives Docker a CRI socket. The kubelet takes its endpoint from `--container-runtime-endpoint` (set in `/var/lib/kubelet/kubeadm-flags.env` or a systemd drop-in). The same setting exists as `containerRuntimeEndpoint` in the KubeletConfiguration file `/var/lib/kubelet/config.yaml`; if both are set, the flag wins. A wrong path in either place leaves the node `NotReady`. The runtime also shows up as `containerRuntimeVersion` in `kubectl get node -o wide` (`containerd://...`).

`crictl` is the debugging client for CRI. It talks to the runtime directly, so it works when the API server does not, and it sees containers by their runtime IDs, not by Kubernetes names. It reads `/etc/crictl.yaml`:

```yaml
runtime-endpoint: unix:///run/containerd/containerd.sock
image-endpoint: unix:///run/containerd/containerd.sock
timeout: 10
```

```bash
crictl ps                      # running containers (add -a for exited ones)
crictl pods                    # Pod sandboxes
crictl images
crictl logs <container-id>
crictl inspect <container-id>
crictl --runtime-endpoint unix:///run/containerd/containerd.sock ps
```

Both the kubelet and the runtime must agree on the cgroup driver (`systemd` on a systemd host). A **RuntimeClass** lets a Pod pick a different runtime handler; that is a feature on top of CRI, not a replacement for it. The `handler` must match a runtime configured in containerd on the node (the default one is `runc`):

```yaml
apiVersion: node.k8s.io/v1
kind: RuntimeClass
metadata:
  name: standard-runc
handler: runc
```

A Pod then sets `spec.runtimeClassName: standard-runc`. If the handler does not exist on the node, the Pod stays in `ContainerCreating` with a `FailedCreatePodSandBox` event. RuntimeClass is cluster-scoped.

### CNI: Pod networking plugins

CNI is a specification for executables. When the runtime creates a Pod sandbox it runs the network plugin with the operation `ADD`; on removal it runs `DEL`. Two directories matter on every node:

- `/etc/cni/net.d/`: the network configuration. If several files exist, the runtime uses the first one in lexical order.
- `/opt/cni/bin/`: the plugin binaries (`bridge`, `ptp`, `host-local`, `portmap`, `loopback`, and the vendor's own).

A config file is JSON with `cniVersion`, `name` and either one plugin or a `plugins` list (a *conflist*, whose plugins run as a chain). The **IPAM** plugin inside it hands out addresses; `host-local` takes them from a per-node range, which is why each node owns a slice of the Pod CIDR (`kubectl get node NODE -o jsonpath={.spec.podCIDR}`). The Pod CIDR is chosen when the cluster is created (`kubeadm init --pod-network-cidr`) and the plugin must be configured to match it.

On this cluster the plugin is **kindnet**, a DaemonSet in `kube-system` that writes `/etc/cni/net.d/10-kindnet.conflist` and also enforces NetworkPolicy. Do not edit that file: kindnet rewrites it. Calico and Cilium install the same way real clusters get them: you apply a manifest (or Helm chart, or an operator plus an `Installation` object), the DaemonSet drops its config into `/etc/cni/net.d` and binaries into `/opt/cni/bin`.

Symptoms of a missing or broken CNI: nodes `NotReady` with `NetworkPluginNotReady` / "cni plugin not initialized", CoreDNS Pods stuck `ContainerCreating`, and Pod events saying `failed to setup network for sandbox`. Check the config directory, the binary directory, then the CNI DaemonSet Pods.

### CSI: storage drivers

CSI does for storage what CNI does for networking. A driver has two halves:

- a **controller plugin** (usually a Deployment or StatefulSet) that creates and deletes volumes, attaches them, resizes and snapshots them, running next to sidecars such as `external-provisioner`, `external-attacher` and `external-resizer`;
- a **node plugin** (a DaemonSet) that formats and mounts the volume on the node where the Pod runs, registered with the kubelet through a `node-driver-registrar` sidecar.

The objects you can see:

```bash
k get csidrivers          # CSIDriver: one per installed driver (cluster-scoped)
k get csinodes            # CSINode: which drivers are registered on each node
k get sc                  # StorageClass: the "provisioner" field names the driver
k get volumeattachments   # only for drivers with attachRequired: true
```

A **CSIDriver** object describes how the kubelet should treat the driver: `attachRequired`, `podInfoOnMount`, `fsGroupPolicy`, `volumeLifecycleModes`. A **StorageClass** whose `provisioner` equals the driver name triggers dynamic provisioning, and the resulting PV carries `spec.csi.driver` and `spec.csi.volumeHandle`. A StorageClass that names a driver nobody installed leaves its PVCs `Pending` with an event like `waiting for a volume to be created, either by external provisioner "..." or manually created`.

The `standard` class on this cluster uses `rancher.io/local-path`. That is an external provisioner creating hostPath-style PVs, **not** a CSI driver, so `k get csidrivers` is empty. Expect that distinction on the exam.

### CustomResourceDefinitions

A CRD teaches the API server a new resource type. After you create one, the type has REST endpoints, is stored in etcd, works with `kubectl get/describe/delete`, RBAC and watches, and survives like any built-in object. The anatomy:

```yaml
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: backups.stash.example.com       # must be <plural>.<group>
spec:
  group: stash.example.com
  scope: Namespaced                     # or Cluster
  names:
    plural: backups
    singular: backup
    kind: Backup
    shortNames: [bk]
  versions:
  - name: v1
    served: true                        # the API answers on this version
    storage: true                       # exactly one version is stored
    schema:
      openAPIV3Schema:
        type: object
        properties:
          spec:
            type: object
            required: [target]
            properties:
              target: {type: string}
              keepDays: {type: integer, minimum: 1, default: 7}
              mode: {type: string, enum: [full, incremental]}
    additionalPrinterColumns:
    - {name: Target, type: string, jsonPath: .spec.target}
```

Points that matter: `metadata.name` must equal `plural.group` or the API rejects it; every version needs a **structural** schema (a `type` on each node); exactly one version has `storage: true`; `scope` cannot be changed later. Fields not in the schema are **pruned**, dropped on write, unless the node has `x-kubernetes-preserve-unknown-fields: true`. Current kubectl validates strictly by default and refuses an unknown field with a `strict decoding error`; the drop is silent only when validation is off (`--validate=false`) or the object is written by a client that does no validation, such as a controller. `subresources: {status: {}}` gives the object a `/status` endpoint so controllers can write status without touching spec. Extra rules can be written in CEL with `x-kubernetes-validations`. When you serve several versions, `conversion.strategy` defaults to `None`, which only rewrites `apiVersion`.

Discovery and documentation work like for built-in types:

```bash
k get crd
k api-resources --api-group=stash.example.com
k explain backup.spec                    # reads the schema from the CRD
k wait --for=condition=Established crd/backups.stash.example.com
```

Deleting a CRD deletes every object of that type, in every namespace.

### Custom resources and operators

Once the CRD is **Established**, you write objects of the new kind like any other:

```yaml
apiVersion: stash.example.com/v1
kind: Backup
metadata:
  name: nightly
  namespace: shop
spec:
  target: orders-db
  keepDays: 14
```

`k get backups -n shop`, `k get bk -A`, `k describe backup nightly` all work, and RBAC uses the group and plural: `apiGroups: ["stash.example.com"]`, `resources: ["backups"]`. A custom resource of a cluster-scoped CRD cannot be granted by a namespaced Role; use a ClusterRole with a ClusterRoleBinding. Worked example, letting ServiceAccount `bot` read `Backup` objects: `k create role backup-reader -n shop --verb=get,list --resource=backups.stash.example.com`, bind it with `k create rolebinding backup-reader -n shop --role=backup-reader --serviceaccount=shop:bot`, and prove it with `k auth can-i list backups.stash.example.com -n shop --as system:serviceaccount:shop:bot`. On its own a custom resource does nothing. It is stored data. An **operator** adds the behaviour: a controller (normally a Deployment) that watches the custom resources and creates or fixes ordinary objects such as Pods, Services and Secrets until reality matches `spec`, then reports in `status`. Operators bring their own CRDs, a ServiceAccount, a ClusterRole and binding, and the controller Deployment.

If the controller is gone but a custom resource carries a **finalizer**, deleting the object hangs in `Terminating`: nobody is left to remove the finalizer. The break-glass fix is `k patch NAME -p '{"metadata":{"finalizers":null}}' --type=merge`.

### Installing operators and admission control

Operators arrive as a manifest bundle or a Helm chart. The order that matters is: CRDs first, wait until they are Established, then the controller, then the custom resources.

```bash
k apply -f https://example.org/operator.yaml      # or a local file
k apply --server-side -f operator.yaml            # for large CRDs ("annotation too long")
k -n operator-system rollout status deploy/controller-manager
helm install op ./chart -n operator-system --create-namespace
helm show crds ./chart
```

Helm installs the files in a chart's `crds/` directory but never upgrades or deletes them, so CRD changes need a separate `kubectl apply`. Calico's operator method is the textbook case: apply the operator manifest, then create the `Installation` custom resource that tells it what to deploy.

Also on the exam: **admission control**. Mutating and validating admission webhooks call out to a service; the built-in alternative is the **ValidatingAdmissionPolicy** (GA), which evaluates CEL expressions inside the API server with no webhook. A policy defines `matchConstraints` and `validations` (plus an optional `paramKind` that points at a parameter object holding settings, referenced by `paramRef` in the binding); a `ValidatingAdmissionPolicyBinding` turns it on, with `validationActions` such as `Deny`, `Warn` or `Audit`. A policy without a binding does nothing. A CEL-based `MutatingAdmissionPolicy` is the mutating counterpart; check its status in the docs for your version. A CEL-based `MutatingAdmissionPolicy` also exists as the mutating counterpart; check the docs for its status on your version.

### Exam traps

- CRDs are cluster-scoped, even when the objects are namespaced. Do not put `-n` on `k get crd`.
- `metadata.name` of a CRD must be `<plural>.<group>`, written exactly. A mismatch is the most common creation error.
- Create the custom resource only after `Established`; otherwise `no matches for kind`.
- The schema prunes unknown fields. kubectl normally rejects them, but a client without validation loses them silently. If a field "vanishes", the CRD schema lacks it.
- Exactly one version has `storage: true`; `served: false` makes the version answer `no matches for kind`.
- `k get csidrivers` empty does not mean no storage: `standard` is local-path, not CSI.
- `crictl` needs a reachable endpoint. `/etc/crictl.yaml` is a file you may have to read or fix.
- Do not hand-edit CNI files that a DaemonSet manages; fix the DaemonSet or the Pod CIDR instead.
- A policy without a binding does nothing, and a binding with only `Warn` or `Audit` lets requests through.

### Do it fast

```bash
k get crd | grep example.com
k explain widget.spec                        # then --recursive for the whole tree
k api-resources --api-group=example.com
k get crd NAME -o jsonpath='{.spec.versions[*].name}'
k apply -f crd.yaml && k wait --for=condition=Established crd/NAME
k get csidrivers; k get sc; k get csinodes
cat /etc/crictl.yaml; crictl ps; crictl pods
ls /etc/cni/net.d /opt/cni/bin; k get node NODE -o jsonpath={.spec.podCIDR}
```

Docs to search: "CustomResourceDefinition" (the Extend Kubernetes task page has a full example), "Network Plugins", "Container Runtimes", "Storage Classes", "Validating Admission Policy".
