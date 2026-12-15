### Why StorageClasses exist

A PersistentVolumeClaim asks for storage ("1Gi, ReadWriteOnce"). Somebody has to produce the matching PersistentVolume. In a static setup an administrator creates PVs by hand and the claim binds to one that fits. That does not scale, so Kubernetes has **dynamic provisioning**: the claim names a **StorageClass**, and a **provisioner** (usually a CSI driver running in the cluster) creates the volume and the PV object on demand.

The flow to keep in your head:

1. You create a PVC with `storageClassName: fast`.
2. The StorageClass `fast` names a `provisioner`, for example `rancher.io/local-path`.
3. That provisioner is a controller running in the cluster. It watches for claims that name its provisioner, creates the storage, then creates the PV.
4. The PV controller binds the PV to the PVC and the claim turns `Bound`.

The StorageClass is only a recipe. It holds no data and no running code. If the provisioner Pod is missing or its name does not match, the claim waits forever. A StorageClass is **cluster-scoped**, so there is no `-n` for it, and deleting one never touches PVs or PVCs that already exist.

On the lab cluster the provisioner is the local-path provisioner (namespace `local-path-storage`) and the one class is `standard`. It keeps volumes as directories on the node's disk, which is perfect for practice and has two limits you must remember: no expansion, and a volume is tied to the node it was created on.

### Anatomy of a StorageClass

```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: fast
provisioner: rancher.io/local-path
parameters: {}
reclaimPolicy: Retain
volumeBindingMode: WaitForFirstConsumer
allowVolumeExpansion: true
mountOptions:
- noatime
```

The fields, and their defaults when omitted:

- `provisioner` (required): who creates volumes. The special value `kubernetes.io/no-provisioner` means "nobody": the class only labels PVs you create yourself, as with local volumes.
- `parameters`: a map of strings passed to the provisioner. What is valid depends entirely on the driver.
- `reclaimPolicy`: `Delete` (the default) or `Retain`. It is copied onto every PV the class creates. With `Delete`, removing the PVC removes the PV and the data. With `Retain` the PV survives in `Released` state.
- `volumeBindingMode`: `Immediate` (the default) or `WaitForFirstConsumer`.
- `allowVolumeExpansion`: `false` unless set. Allows claims of this class to be grown.
- `mountOptions`: passed to the mount of every PV. A bad option makes the mount fail, not the provisioning.
- `allowedTopologies`: limits where volumes may be created (zones, nodes). It is also fixed after creation.

`provisioner`, `parameters`, `reclaimPolicy`, `volumeBindingMode` and `allowedTopologies` cannot be changed after creation. To change one, delete the class and create it again; existing PVs are unaffected because they carry their own copy. `allowVolumeExpansion` can be patched at any time.

Read the classes with `k get sc`:

```
NAME                 PROVISIONER             RECLAIMPOLICY   VOLUMEBINDINGMODE      ALLOWVOLUMEEXPANSION   AGE
standard (default)   rancher.io/local-path   Delete          WaitForFirstConsumer   false                  3d
```

### The default class

A PVC with no `storageClassName` at all gets the **default** class. A class is the default when it carries the annotation `storageclass.kubernetes.io/is-default-class: "true"`; `k get sc` then prints `(default)` after the name.

```bash
k patch sc fast -p '{"metadata":{"annotations":{"storageclass.kubernetes.io/is-default-class":"true"}}}'
k annotate sc standard storageclass.kubernetes.io/is-default-class-     # remove the flag
```

Rules worth knowing cold:

- Aim for exactly one default. If several carry the annotation, the most recently created one is used for new claims, which is a classic way to break a cluster silently. Moving the default means un-flagging the old class and flagging the new one.
- The class is stamped into the PVC when the claim is **created**, and `spec.storageClassName` of a PVC cannot be changed afterwards. Changing the default later does not rewrite claims already stamped. (One exception since v1.28: a claim created while no default existed stays unset and is assigned the default once one appears.)
- `storageClassName: ""` (empty string, quoted) means "no class": no defaulting, no provisioning, only static binding to a PV that also has no class. Leaving the field out is a different thing.
- A PVC naming a class that does not exist stays `Pending` until that class is created.

### WaitForFirstConsumer and binding modes

With `Immediate`, the volume is created and bound the moment the PVC exists. For storage that is tied to a place (a zone, a node's local disk) this is a trap: the volume may be created where the Pod cannot run, and the Pod is then stuck.

`WaitForFirstConsumer` delays both provisioning and binding until a Pod that uses the claim exists. The scheduler picks a node considering the Pod's own constraints (resources, affinity, taints) plus the volume's, records its choice on the PVC, and only then does the provisioner create the volume at that spot.

So with this mode a lone PVC sitting in `Pending` is **normal**:

```
NAME   STATUS    VOLUME   CAPACITY   ACCESS MODES   STORAGECLASS   VOLUMEATTRIBUTESCLASS   AGE
data   Pending                                      standard       <unset>                 12s
```

```
Events:
  Normal  WaitForFirstConsumer  persistentvolume-controller  waiting for first consumer to be created before binding
```

Create a Pod that mounts it, and the sequence continues: the claim gets a selected node, the provisioner reports `Provisioning` then `ProvisioningSucceeded`, the claim becomes `Bound`, and the Pod starts. Two consequences: describe the **PVC** to see why it waits, and never set `nodeName` on a Pod that uses such a claim, because that bypasses the scheduler and nobody ever picks a node for the volume.

Worked example, end to end: create a class `keep` (provisioner `rancher.io/local-path`, `reclaimPolicy: Retain`, `WaitForFirstConsumer`), then a PVC in namespace `demo` with `storageClassName: keep`. `k -n demo get pvc` shows `Pending`, which is normal. Start a Pod that mounts the claim; now `k -n demo get pvc` and `k get pv` show `Bound`, and the PV's reclaim policy is `Retain`, copied from the class. Delete the PVC and the PV turns `Released`: the data stays.

### StatefulSets and claim templates

Pods of a Deployment that name one claim all share it, which is wrong for a database where every replica needs its own disk. A StatefulSet solves this with `volumeClaimTemplates`: a list of PVC blueprints. For every replica and every template the controller creates one claim named `<template>-<statefulset>-<ordinal>`, so template `data` of StatefulSet `ledger` gives `data-ledger-0`, `data-ledger-1` and so on. Two templates and three replicas mean six claims.

```yaml
spec:
  serviceName: ledger
  replicas: 2
  template:
    spec:
      containers:
      - name: ledger
        image: busybox:1.37
        volumeMounts:
        - name: data
          mountPath: /var/data
  volumeClaimTemplates:
  - metadata:
      name: data
    spec:
      storageClassName: standard
      accessModes: ["ReadWriteOnce"]
      resources:
        requests:
          storage: 200Mi
```

The template name must match a `volumeMounts` name; you do not list it under `volumes`. With a WaitForFirstConsumer class each claim is provisioned on the node where its Pod lands. Claims are **kept** when a Pod is deleted, when the set scales down or even when the StatefulSet is deleted (the default retention policy is `Retain`; `persistentVolumeClaimRetentionPolicy` can change that), so a replica that comes back with the same ordinal finds its old data. Delete the claims yourself when you really want them gone.

### Expanding a PVC

Growing a claim needs three things: the class has `allowVolumeExpansion: true`, the driver supports resize, and the claim is bound. Then you raise the request:

```bash
k patch sc fast -p '{"allowVolumeExpansion":true}'
k patch pvc data -p '{"spec":{"resources":{"requests":{"storage":"5Gi"}}}}'
k get pvc data -w
```

You can only grow: asking for less is refused. The driver first enlarges the volume, then the filesystem is resized on the node, sometimes only after the Pod restarts; while it waits, the claim shows a `FileSystemResizePending` condition. `status.capacity` shows the real size, `spec.resources.requests` the wish. If the class does not allow expansion, the API server rejects the edit with a message saying the storage class must support resize. The fix is on the class (`allowVolumeExpansion`), not on the claim.

The local-path provisioner on the lab cluster does **not** support expansion. Learn the procedure, set the field, check the spec, but do not wait for a resize to finish here.

### Snapshots in brief

Also on the exam as background: a **VolumeSnapshot** (API group `snapshot.storage.k8s.io`) is a point-in-time copy of a PVC. A **VolumeSnapshotClass** names the CSI driver, like a StorageClass does, and a VolumeSnapshotContent is the backing object. You create a snapshot with `source.persistentVolumeClaimName`, and restore by creating a new PVC whose `dataSource` points at the snapshot (`kind: VolumeSnapshot`, `apiGroup: snapshot.storage.k8s.io`). These kinds are CRDs, and they work only when the snapshot CRDs and snapshot controller are installed and the CSI driver supports snapshots. The local-path provisioner does not.

### Exam traps

- `WaitForFirstConsumer` Pending is not a fault. Look for the missing consumer Pod before you hunt for errors.
- Two default classes: the newest wins. Un-flag the old one first, and check with `k get sc`.
- `storageClassName: ""` and an omitted field are opposites. The empty string stops defaulting.
- A PVC's class cannot be edited. A wrong class means delete and recreate the claim (and the Pod using it).
- A StorageClass cannot be edited for provisioner, parameters, reclaimPolicy or binding mode. Delete and recreate it.
- A PV keeps the `reclaimPolicy` it was created with. Recreating the class later never changes PVs that already exist.
- A claim with a typo in the provisioner name waits silently: check the class's `provisioner` against the provisioner Pod's name and `k describe pvc`.
- Resizing needs `allowVolumeExpansion` on the class the claim **uses**, not on a similarly named one.

### Do it fast

```bash
k get sc
k describe sc standard
k create -f sc.yaml                       # no imperative create for sc: write the YAML
k patch sc NAME -p '{"allowVolumeExpansion":true}'
k annotate sc NAME storageclass.kubernetes.io/is-default-class=true --overwrite
k describe pvc NAME                       # events explain Pending
k get pvc,pv
k get pvc NAME -o jsonpath='{.spec.storageClassName}'
k -n local-path-storage get pods          # is the provisioner alive?
```

For the manifest, search the docs for "Storage Classes" and copy the example. For resizing, search "Expanding Persistent Volumes Claims". There is no `kubectl create storageclass`, so keep a minimal StorageClass in your fingers.
