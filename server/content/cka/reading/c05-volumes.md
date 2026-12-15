### Why Pods need volumes

A container's filesystem is born with the container and dies with it. When the kubelet restarts a crashed container, the new one starts from the image again and everything the old one wrote is gone. A **volume** is a directory declared at Pod level and mounted into one or more containers, so data can outlive a container, be shared between containers, or arrive from outside (a ConfigMap, a Secret, a disk).

Every volume takes two entries in the Pod spec: the volume itself under `spec.volumes` (a name plus exactly one source), and a mount under `containers[].volumeMounts` (`name` matching the volume, `mountPath` inside the container). A name that does not match is rejected at creation. Optional mount fields you will meet: `readOnly: true`, `subPath` (mount one sub-directory or file of the volume) and `subPathExpr`.

```yaml
spec:
  containers:
  - name: app
    image: busybox:1.37
    command: ["sleep", "3600"]
    volumeMounts:
    - name: scratch
      mountPath: /work
  volumes:
  - name: scratch
    emptyDir: {}
```

### Ephemeral volumes: emptyDir, hostPath, configMap, secret

**emptyDir** is created empty when the Pod is assigned to a node and deleted when the Pod leaves that node for good. It survives container crashes and restarts (the Pod is still there), so it is the tool for scratch space and for sharing files between containers of one Pod. `medium: Memory` backs it with tmpfs: fast, never touches disk, but every byte counts against the container's memory limit. `sizeLimit` caps the size; a Pod that writes past it is evicted.

```yaml
volumes:
- name: cache
  emptyDir:
    medium: Memory
    sizeLimit: 64Mi
```

**hostPath** mounts a file or directory of the node's own filesystem. The data stays when the Pod goes, but it lives on one node, so a rescheduled Pod may find a different (or empty) directory. It also exposes the node to the Pod, so on the exam use it for static PVs and quick demos, not for anything real. The optional `type` makes the kubelet check or create the path first:

| type | behaviour |
|---|---|
| (empty, the default) | no check at all |
| `DirectoryOrCreate` / `FileOrCreate` | create it (mode 0755 / 0644, owner root) if missing |
| `Directory` / `File` | must already exist, otherwise the Pod stays in ContainerCreating with a `FailedMount` event |
| `Socket`, `CharDevice`, `BlockDevice` | must exist and be of that kind |

**configMap** and **secret** volumes turn keys into files (one file per key, or per entry of `items`). They are always read-only for the container, `defaultMode` sets the file permissions, and the secret volume is backed by tmpfs on the node. The creation commands, update behaviour and env-var use belong to the ConfigMaps and Secrets module; here you only need to mount them. Remember that a mount **hides** whatever the image had at that path.

A **projected** volume merges several sources (`secret`, `configMap`, `downwardAPI`, `serviceAccountToken`) into a single directory:

```yaml
volumes:
- name: bundle
  projected:
    sources:
    - configMap:
        name: app-cfg
    - secret:
        name: app-token
```

### PersistentVolumes and PersistentVolumeClaims

Persistent storage is split in two so that developers do not need to know where the disk is. A **PersistentVolume (PV)** is a piece of storage in the cluster, created by an admin or a provisioner. It is **cluster-scoped**: no namespace. A **PersistentVolumeClaim (PVC)** is a namespaced request for storage. A Pod never mounts a PV directly; it names a PVC:

```yaml
volumes:
- name: data
  persistentVolumeClaim:
    claimName: orders-data
```

Key PV fields: `capacity.storage`, `accessModes`, `persistentVolumeReclaimPolicy`, `storageClassName`, `volumeMode`, `nodeAffinity` and the source (`hostPath`, `local`, `nfs`, a CSI driver ...).

```yaml
apiVersion: v1
kind: PersistentVolume
metadata:
  name: orders-pv
spec:
  capacity:
    storage: 2Gi
  accessModes: ["ReadWriteOnce"]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: manual-orders
  hostPath:
    path: /srv/orders
    type: DirectoryOrCreate
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: orders-data
  namespace: shop
spec:
  accessModes: ["ReadWriteOnce"]
  storageClassName: manual-orders
  resources:
    requests:
      storage: 1Gi
```

A `local` PV (`local.path`) must carry a `nodeAffinity` naming the node that owns the disk, usually on `kubernetes.io/hostname`, so the scheduler puts the Pod where the data is.

**Also on the exam:** the source block differs per backend. An NFS volume names the host and export, `nfs: {server: 10.0.0.5, path: /exports/data}`, and many nodes can mount it, so RWX is possible. A CSI volume names the driver and the driver's own ID, `csi: {driver: ebs.csi.example.com, volumeHandle: vol-0123}`; PVs made by provisioners usually look like this. `iscsi` and `fc` expose block storage. A **generic ephemeral volume** puts a claim template inline in the Pod (`ephemeral.volumeClaimTemplate`): the claim is created with the Pod and deleted with it, which gives a provisioned volume with Pod lifetime.

### How a claim binds

The control plane matches a PVC to an Available PV when **all** of these hold:

1. `storageClassName` is identical. `""` means "no class" and only matches PVs with no class. If the PVC **omits** the field and the cluster has a default StorageClass, the default (`standard` in this lab) is filled in, and the claim is then served by that class, not by your hand-made PV.
2. The PV offers every access mode the PVC asks for.
3. The PV capacity is at least the request. The claim gets the **whole** PV: ask 1Gi, bind a 5Gi PV, and `kubectl get pvc` shows 5Gi.
4. `volumeMode` is equal (`Filesystem` is the default, `Block` hands over a raw device with `volumeDevices` and `devicePath`).
5. If the PVC has a `selector`, the PV labels satisfy it. If it has `volumeName`, only that PV qualifies.

```
PVC shop/orders-data  --binds 1:1-->  PV orders-pv  -->  /srv/orders on the node
```

Worked example with the PV and PVC above: apply both, then `k -n shop get pvc orders-data` must show `Bound` with VOLUME `orders-pv`. Mount the claim in a Pod, write a file in the mount, delete the Pod and start another on the same claim: the file is still there. If the claim stays Pending, compare class, modes, size and volumeMode with `k get pv`.

Binding is one-to-one. A claim that finds nothing stays **Pending** and retries as PVs appear. PV phases: **Available** (free), **Bound**, **Released** (its claim was deleted, but the PV still remembers it) and **Failed** (automatic reclamation failed). PVC phases: Pending, Bound, Lost.

To reserve a PV for one claim, put the claim's name and namespace in the PV's `spec.claimRef`; to pick a PV from the claim side use `spec.volumeName`. Most PVC fields cannot be changed after creation: a wrong class or access mode means delete and recreate (only `resources.requests` may grow, and only when the class allows expansion; `volumeAttributesClassName`, which selects a driver-defined set of volume attributes, can also be changed on a live claim).

### Access modes and reclaim policies

Access modes describe how the volume can be attached; they are not a permission system and Kubernetes does not stop a writer on a "ReadOnlyMany" volume, the volume plugin decides what is possible.

| mode | short | meaning |
|---|---|---|
| ReadWriteOnce | RWO | read-write by Pods on a single node (several Pods on that node are fine) |
| ReadOnlyMany | ROX | read-only by many nodes |
| ReadWriteMany | RWX | read-write by many nodes |
| ReadWriteOncePod | RWOP | read-write by exactly one Pod in the whole cluster |

The **reclaim policy** says what happens to the PV when its claim is deleted. **Retain** keeps the PV object and the data: the PV goes to Released and is not offered to new claims, because `spec.claimRef` still points at the old PVC. **Delete** removes the PV and, if the plugin supports it, the underlying storage. A PV you create by hand defaults to Retain; a dynamically provisioned PV copies the StorageClass `reclaimPolicy`, which is Delete unless set otherwise. `Recycle` is deprecated and gone from the exam. Change the policy of an existing PV with `kubectl patch pv NAME -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'`.

To reuse a Released PV after you are done with its data, clear the stale reference and it returns to Available:

```bash
kubectl patch pv orders-pv --type=json -p='[{"op":"remove","path":"/spec/claimRef"}]'
```

The data is still on the volume; wipe it first if the next user must not see it.

### Using a claim and reading problems

Mount a claim like any volume, with `readOnly` on the mount (or on the `persistentVolumeClaim` source) when the app should not write, and `subPath` to give each container its own directory of one volume. `subPathExpr` does the same with a name built from environment variables, for example `subPathExpr: $(POD_NAME)` gives every Pod of a Deployment its own folder (the variable must be defined in the container's `env`):

```yaml
containers:
- name: db
  image: redis:7-alpine
  volumeMounts:
  - name: data
    mountPath: /data
    subPath: redis
```

Deleting a PVC that a running Pod uses does not remove it at once: the `kubernetes.io/pvc-protection` finalizer keeps it **Terminating** until no Pod uses it (the same idea guards PVs with `pv-protection`). Pod problems and what to read:

- Pod Pending, event `FailedScheduling` mentioning unbound PersistentVolumeClaims: look at the PVC.
- PVC Pending: `kubectl describe pvc` events, for example `no persistent volumes available for this claim and no storage class is set`, or a class that does not exist. Compare class, modes, size and volumeMode with `kubectl get pv`.
- Pod ContainerCreating with `FailedMount`: a missing hostPath of type `Directory`, a missing ConfigMap or Secret, or a wrong claim name.

### Exam traps

- A PVC without `storageClassName` gets the default class; to bind a hand-made PV with no class write `storageClassName: ""` on both sides.
- PVs have no namespace: do not pass `-n` to `get pv`, and pick a name no one else uses.
- A Released PV never binds again by itself. The claimRef must be removed.
- A bigger PV binds to a smaller claim and the claim reports the PV's size.
- `defaultMode: 0400` is octal in YAML, and JSON shows it as 256.
- Mounting a ConfigMap or Secret on a directory hides the image's own files in it.
- The mount `name` must equal the volume `name`.
- RWO limits nodes, not Pods; RWOP limits Pods.
- hostPath data lives on whichever node runs the Pod.

### Do it fast

```bash
k get pv,pvc -A
k describe pvc NAME -n NS            # events explain Pending
k patch pv NAME -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'
k patch pv NAME --type=json -p='[{"op":"remove","path":"/spec/claimRef"}]'
k get pv -o custom-columns=NAME:.metadata.name,CLAIM:.spec.claimRef.name,POLICY:.spec.persistentVolumeReclaimPolicy
k run p --image=busybox:1.37 --dry-run=client -o yaml -- sleep 3600 > p.yaml   # then add volumes
```

There is no imperative command for PVs or PVCs, so copy a manifest: search kubernetes.io/docs for "Persistent Volumes" (PV, PVC and phases) and "Volumes" (emptyDir, hostPath, projected).
