### What etcd holds and why you back it up

etcd is the one place where a Kubernetes cluster keeps its state. Every object you can `kubectl get`, from Nodes and Namespaces to Secrets and ConfigMaps, is a key in etcd, and only the API server talks to it. Nothing else stores the desired state: if etcd is lost and you have no copy, the cluster forgets what it was supposed to run, even though containers may still be running on the nodes.

That is why the exam asks for backups. A **snapshot** is a single consistent file of the whole key space at one revision. It does not contain your container images, your Pod logs or the contents of PersistentVolumes. It also does not contain the certificates under `/etc/kubernetes/pki`, so a full disaster plan backs those up as well. On a kubeadm cluster, etcd runs as a **static Pod** on the control plane node, defined by `/etc/kubernetes/manifests/etcd.yaml`, and its data lives in `/var/lib/etcd` on the node. Clients reach it on port 2379; peers talk on 2380. You can look at a stored object directly with `etcdctl get /registry/secrets/<namespace>/<name> --print-value-only` (plus the connection flags from the next section): without encryption at rest the API server stores Secrets as plain bytes, so a snapshot file deserves the same protection as the Secrets in it.

Two tools matter. `etcdctl` talks to a running etcd over the network (save a snapshot, list members, check health). `etcdutl` works on files on disk, with no running server (inspect a snapshot, restore one). Tasks usually start with `ETCDCTL_API=3`; on current releases version 3 is already the default, but exporting it is harmless.

```text
 kubectl / API server  --->  etcd (static Pod, :2379, data in /var/lib/etcd)
                                  |  etcdctl snapshot save   (online, needs TLS flags)
                                  v
                          /opt/backup/snap.db  --- etcdutl snapshot status (offline check)
                                  |  etcdutl snapshot restore --data-dir NEW
                                  v
                          /var/lib/etcd-restore  <--- edit hostPath of etcd-data in etcd.yaml
```

### Finding endpoints and certificates

etcd only answers clients that present a certificate signed by its own CA. You do not need to guess the paths. The manifest tells you:

```bash
grep -E 'listen-client|cert-file|key-file|trusted-ca|data-dir' /etc/kubernetes/manifests/etcd.yaml
```

On a kubeadm cluster the interesting lines look like this:

```yaml
    - --cert-file=/etc/kubernetes/pki/etcd/server.crt
    - --key-file=/etc/kubernetes/pki/etcd/server.key
    - --trusted-ca-file=/etc/kubernetes/pki/etcd/ca.crt
    - --listen-client-urls=https://127.0.0.1:2379,https://172.18.0.2:2379
    - --data-dir=/var/lib/etcd
```

Map them to client flags: `--trusted-ca-file` is what you pass as `--cacert`, `--cert-file` as `--cert`, `--key-file` as `--key`, and one of the `--listen-client-urls` as `--endpoints`. The server certificate is also valid for client authentication, so it works as a client certificate. kubeadm additionally creates `healthcheck-client.crt` and `.key` in the same directory, made for exactly this job. Do not use the Kubernetes CA (`/etc/kubernetes/pki/ca.crt`): etcd has its own CA in `pki/etcd/`, and mixing them up gives `certificate signed by unknown authority`.

The data directory is the `--data-dir` argument, and the hostPath volume named `etcd-data` further down the manifest says which directory on the node it really is.

Two more places confirm the same facts. The API server's own manifest has `--etcd-servers=https://127.0.0.1:2379` plus `--etcd-cafile`, `--etcd-certfile` and `--etcd-keyfile`: those are the client settings the API server itself uses, and they work for `etcdctl` too. And `kubectl -n kube-system describe pod etcd-<node>` shows the same command line as the manifest. If a task says etcd is **external** (not a Pod on the control plane), there is no etcd manifest to read; take the endpoints and client certificates from the `kube-apiserver` manifest instead.

### Taking a snapshot

```bash
mkdir -p /opt/backup
ETCDCTL_API=3 etcdctl snapshot save /opt/backup/etcd-snap.db \
  --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key
```

The first argument is the output file. `snapshot save` accepts exactly one endpoint, and it will not create the parent directory, so `mkdir -p` first. It prints `Snapshot saved at /opt/backup/etcd-snap.db` on success. Run it on the control plane node (the exam task says which one to `ssh` into); `etcdctl` there reaches etcd on localhost.

If you leave out the certificate flags you get a timeout or a TLS error, not a helpful message. If all four connection flags are right and it still hangs, check the port in `--endpoints` against `--listen-client-urls`.

### Checking a snapshot

A file that exists is not a file that works. Verify it:

```bash
etcdutl snapshot status /opt/backup/etcd-snap.db -w table
```

You get the hash, the revision, the number of keys and the size. A truncated or corrupt file fails with an error instead. `etcdctl snapshot status` still exists in some versions but is deprecated in favour of `etcdutl`, so use `etcdutl`. This command reads the file only, so it needs no endpoint and no certificates.

### Restoring into a new data directory

Restoring is done with `etcdutl`, offline, and it must write to a directory that does not exist yet (or is empty):

```bash
etcdutl snapshot restore /opt/backup/etcd-snap.db --data-dir /var/lib/etcd-restore
```

The result is a fresh data directory containing a `member/` folder. The old `/var/lib/etcd` is not touched, which is exactly what you want: if the restore goes wrong you still have the original. Do not restore on top of the live directory and do not delete it. `etcdctl snapshot restore` is the deprecated spelling of the same operation. If a snapshot file was copied rather than produced by `snapshot save`, its integrity hash can be missing; `--skip-hash-check` is the flag for that case. A single-node kubeadm restore needs no other flags.

A snapshot is a copy of one moment. It holds a **revision** number that grows with every write to the cluster. Restoring brings the whole key space back to that moment: objects created later disappear, objects deleted later reappear. That is the point of a restore, but it is also why you restore only when the live data is lost or damaged, and why you take a fresh snapshot just before any risky maintenance.

### Pointing etcd at the restored data

etcd is a static Pod, so you change its manifest and the kubelet recreates the Pod. The only edit needed is the hostPath of the data volume:

```yaml
  volumes:
  - hostPath:
      path: /var/lib/etcd-restore     # was /var/lib/etcd
      type: DirectoryOrCreate
    name: etcd-data
```

Leave `--data-dir=/var/lib/etcd` and the container's `mountPath` as they are. Inside the container the path is unchanged; only the node directory behind it changes. If you change the argument but not the volume (or the other way round) etcd starts on an empty, ephemeral directory and the cluster looks wiped.

Saving the manifest triggers the kubelet; it stops the old etcd and starts a new one within a minute or so. While this happens `kubectl` fails with connection errors, and that is normal.

### Also on the exam: an external etcd on its own host

When etcd is **external**, it is usually a systemd service on a separate machine, not a static Pod. The task tells you which host to `ssh` into. The backup is the same `etcdctl snapshot save` with the client files you collected from the `kube-apiserver` manifest. The restore differs in where the settings live: run `etcdutl snapshot restore ... --data-dir /var/lib/etcd-new` on that host, then change the data directory the service uses (the `--data-dir` in its unit file, or the `ETCD_DATA_DIR` line in `/etc/default/etcd` or a similar environment file), run `systemctl daemon-reload` and `systemctl restart etcd`, and verify with `etcdctl endpoint health`. `systemctl cat etcd` shows where the settings come from. There is no hostPath here: the path in the unit is the real directory.

**Worked example.** A task says: "Back up etcd to `/opt/backup/pre-change.db`, then restore it, and make the cluster use the restored data." You grep the manifest for the four client files and the endpoint, run `mkdir -p /opt/backup` and `snapshot save`, check the file with `etcdutl snapshot status`, run `etcdutl snapshot restore ... --data-dir /var/lib/etcd-restore`, change only the `etcd-data` hostPath to that directory, and wait until `kubectl get nodes` answers. Everything you created after the snapshot is gone, which is how you prove the restore took effect.

### Verifying the cluster afterwards

Give it time, then check from the bottom up:

```bash
crictl ps | grep etcd
etcdctl endpoint health --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/healthcheck-client.crt \
  --key=/etc/kubernetes/pki/etcd/healthcheck-client.key
etcdctl member list -w table --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/healthcheck-client.crt \
  --key=/etc/kubernetes/pki/etcd/healthcheck-client.key
kubectl get nodes
kubectl get pods -A
```

`endpoint health` ends with `is healthy: successfully committed proposal`. `member list` shows each member as `started`. Then look at your own data: everything created after the snapshot is gone, and everything deleted after it is back. Controllers will reconcile the difference, so give Pods a moment before judging.

### Exam traps

- Wrong CA: using `/etc/kubernetes/pki/ca.crt` instead of `/etc/kubernetes/pki/etcd/ca.crt`.
- Forgetting `--endpoints` or the whole TLS set. The command hangs instead of failing quickly.
- Saving into a directory that does not exist.
- Using `etcdctl snapshot restore` on a version that no longer offers it. Use `etcdutl`.
- Restoring into the existing `/var/lib/etcd`, or deleting it.
- Editing `--data-dir` in the manifest but not the hostPath (or the reverse).
- Declaring success before the API server answers again. Wait, then verify.
- Never trusting a snapshot you have not checked with `etcdutl snapshot status`.

### Do it fast

```bash
grep -E 'listen-client|cert-file|key-file|trusted-ca|data-dir' /etc/kubernetes/manifests/etcd.yaml
mkdir -p /opt/backup
etcdctl snapshot save /opt/backup/snap.db --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key
etcdutl snapshot status /opt/backup/snap.db -w table
etcdutl snapshot restore /opt/backup/snap.db --data-dir /var/lib/etcd-restore
vi /etc/kubernetes/manifests/etcd.yaml      # hostPath path of etcd-data
```

Search the docs for "Operating etcd clusters for Kubernetes" (the backup and restore sections). Keep the four connection flags in a shell variable or a small file so you type them once.
