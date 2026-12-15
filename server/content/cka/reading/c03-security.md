### The cluster PKI

A kubeadm cluster is held together by TLS client certificates, and nearly all of them live in `/etc/kubernetes/pki` on a control plane node. Think of it as three separate trust domains, each with its own certificate authority (CA):

| Files | Role |
|---|---|
| `ca.crt`, `ca.key` | The **cluster CA**. Signs the API server's serving certificate and every client certificate kubeadm makes, and is what users put in `certificate-authority` of a kubeconfig. |
| `apiserver.crt` | Serving certificate of the API server. Its subject alternative names (SANs) must include every name or IP clients use: the node name, `kubernetes`, `kubernetes.default.svc`, the first Service IP and the control plane endpoint. |
| `apiserver-kubelet-client.crt` | Identity the API server presents when it calls a kubelet (logs, exec, port-forward). |
| `apiserver-etcd-client.crt` | Identity the API server presents to etcd. It is signed by the **etcd CA**, not the cluster CA. |
| `etcd/ca.crt`, `etcd/server.crt`, `etcd/peer.crt`, `etcd/healthcheck-client.crt` | The etcd trust domain: its own CA, the serving certificate, the certificate members use among themselves, and the one for health probes. |
| `front-proxy-ca.crt`, `front-proxy-client.crt` | A third CA used by the aggregation layer, so the API server can forward requests to extension API servers such as metrics-server. |
| `sa.key`, `sa.pub` | Not a certificate: the key pair that signs and verifies ServiceAccount tokens. |

Other identities are not in that directory. `admin.conf`, `controller-manager.conf` and `scheduler.conf` under `/etc/kubernetes` embed their own client certificates. The kubelet's client certificate lives in `/var/lib/kubelet/pki/kubelet-client-current.pem` and is rotated by the kubelet itself (`rotateCertificates: true` in its config).

Leaf certificates made by kubeadm are valid for one year; the three CAs for ten. That asymmetry is the whole renewal story: a cluster that nobody upgrades stops working about a year after `kubeadm init`.

### Reading and renewing certificates

`kubeadm certs check-expiration` is the fast overview. Each row is a certificate (or a kubeconfig that embeds one) with its expiry, the time left, and the CA that signed it; a second table lists the CAs.

```bash
kubeadm certs check-expiration
CERTIFICATE                EXPIRES                  RESIDUAL TIME   CERTIFICATE AUTHORITY   EXTERNALLY MANAGED
admin.conf                 Nov 02, 2027 09:14 UTC   364d            ca                      no
apiserver                  Nov 02, 2027 09:14 UTC   364d            ca                      no
apiserver-etcd-client      Nov 02, 2027 09:14 UTC   364d            etcd-ca                 no
```

For one file, ask openssl. The `-noout` flag suppresses the PEM dump:

```bash
openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -subject -issuer -dates
openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -ext subjectAltName
openssl x509 -in /etc/kubernetes/pki/ca.crt -noout -checkend 86400   # will it expire within a day?
```

`-checkend SECONDS` prints whether the certificate will still be valid after that many seconds, and sets the exit code. To renew, run the renew command on every control plane node, then restart the static Pods so the processes reload the files:

```bash
kubeadm certs renew apiserver          # one certificate
kubeadm certs renew all                # every leaf certificate and kubeconfig, then restart the static Pods
cp /etc/kubernetes/admin.conf ~/.kube/config
```

`renew` never touches the CAs, and certificates marked externally managed are skipped. Running `kubeadm upgrade apply` renews everything too. Renewal replaces the file, but a running process keeps the old certificate in memory until it restarts.

### Adding a user with a CSR and a kubeconfig

The RBAC module showed the idea; here are the exact fields. The user makes a key and a request, the admin wraps the request in a CertificateSigningRequest object, approves it, and hands back the issued certificate.

```bash
openssl genrsa -out noor.key 2048
openssl req -new -key noor.key -out noor.csr -subj "/CN=noor/O=release"
```

```yaml
apiVersion: certificates.k8s.io/v1
kind: CertificateSigningRequest
metadata:
  name: noor
spec:
  request: <base64 -w0 noor.csr>
  signerName: kubernetes.io/kube-apiserver-client
  usages: ["client auth"]
  expirationSeconds: 7200
```

`expirationSeconds` asks for a shorter lifetime than the default (the signer's own limit, one year, caps it); the minimum is 600. There is no `kubectl create csr`, so you write the manifest. Then decide and collect:

```bash
k get csr                                  # CONDITION: Pending
k certificate approve noor                 # or: k certificate deny noor
k get csr noor -o jsonpath='{.status.certificate}' | base64 -d > noor.crt
```

A denied request never receives a certificate. Issued requests are garbage-collected after about an hour, so save the certificate straight away. The finished identity is only a login: with no Role binding for `noor` or group `release`, every call returns `403`.

### Kubeconfig structure and ServiceAccount tokens

A kubeconfig has three lists and a pointer. `clusters` hold a server URL and CA; `users` hold credentials (an embedded or referenced certificate and key, or a `token`); `contexts` pair one cluster, one user and optionally a default namespace; `current-context` says which pair is active.

```bash
k config set-credentials noor --client-certificate=noor.crt --client-key=noor.key --embed-certs=true --kubeconfig=noor.kubeconfig
k config set-cluster lab --server=https://10.0.0.5:6443 --certificate-authority=ca.crt --embed-certs=true --kubeconfig=noor.kubeconfig
k config set-context noor@lab --cluster=lab --user=noor --namespace=web --kubeconfig=noor.kubeconfig
k config use-context noor@lab --kubeconfig=noor.kubeconfig
k config get-contexts                 # the * marks the current one
k config view --minify --raw          # the active context only, secrets included
```

Without `--embed-certs` the file stores paths, so it breaks when copied. `KUBECONFIG=a:b` merges several files (the first file to set a value wins) and `kubectl config view --flatten` writes the merge as one file. `--kubeconfig` overrides the variable, and `k config set-context --current --namespace=web` changes the namespace of the active context.

**ServiceAccount tokens** are a second kind of credential. Pods get a projected token that the kubelet refreshes; it is bound to the Pod and expires. You can request a projected token for a specific audience and lifetime, and `kubectl create token` mints one for use outside a Pod:

```yaml
spec:
  automountServiceAccountToken: false     # Pod value beats the ServiceAccount's
  volumes:
  - name: api-token
    projected:
      sources:
      - serviceAccountToken:
          path: token
          audience: vault
          expirationSeconds: 900
```

```bash
k -n web create token ci --duration=2h --audience=https://kubernetes.default.svc
```

### securityContext at Pod and container level

`securityContext` exists twice: under `spec` (applies to every container and volume of the Pod) and under each container. Some fields exist only at one level, and where both exist the **container value wins**.

| Field | Pod | Container | Effect |
|---|---|---|---|
| `runAsUser`, `runAsGroup` | yes | yes | numeric UID/GID of the main process |
| `runAsNonRoot` | yes | yes | refuse to start if the effective user is root (UID 0) |
| `fsGroup` | yes | no | group owner applied to supported volumes |
| `readOnlyRootFilesystem` | no | yes | the root file system is mounted read-only |
| `allowPrivilegeEscalation` | no | yes | may a process gain more privileges than its parent (setuid) |
| `capabilities.add` / `drop` | no | yes | Linux capabilities, written without the `CAP_` prefix |
| `privileged` | no | yes | all capabilities and host devices |
| `seccompProfile` | yes | yes | `RuntimeDefault` filters risky system calls |

```yaml
spec:
  securityContext:
    runAsUser: 1000
    fsGroup: 2000
  containers:
  - name: app
    image: busybox:1.37
    command: ["sleep", "3600"]
    securityContext:
      runAsUser: 3000          # wins over 1000 for this container
      readOnlyRootFilesystem: true
      allowPrivilegeEscalation: false
      capabilities:
        drop: ["ALL"]
        add: ["NET_BIND_SERVICE"]
```

`runAsNonRoot: true` only checks, it never picks a user: if the image runs as root and you set no non-zero `runAsUser`, the container fails with `CreateContainerConfigError` ("image will run as root"). With a read-only root file system an application that writes to `/tmp` crashes with "Read-only file system"; mount an `emptyDir` there. Verify with `k exec POD -- id`.

### Pod Security Admission

Pod Security Admission (PSA) is a built-in admission plugin that judges Pods against three standards, chosen **per namespace by labels**:

- `privileged`: no restrictions.
- `baseline`: blocks known escalations: privileged containers, host namespaces (`hostNetwork`, `hostPID`, `hostIPC`), `hostPath` volumes, host ports, extra capabilities beyond a short default list.
- `restricted`: current hardening practice, on top of baseline.

Each label is `pod-security.kubernetes.io/<mode>: <level>` with a mode of `enforce` (reject the Pod), `audit` (record an audit annotation, accept) or `warn` (accept, print a warning to the user). You can combine them, and an optional `<mode>-version` label (such as `v1.37` or `latest`) pins which release of the standard applies.

```bash
k label ns web pod-security.kubernetes.io/enforce=baseline pod-security.kubernetes.io/warn=restricted
k label --dry-run=server --overwrite ns web pod-security.kubernetes.io/enforce=restricted   # warns about existing Pods
```

`restricted` demands: `allowPrivilegeEscalation: false`; `runAsNonRoot: true` and no UID 0; `seccompProfile.type` of `RuntimeDefault` or `Localhost`; capabilities dropped to `ALL` (only `NET_BIND_SERVICE` may be added back); no privileged, host namespaces or hostPath; and only safe volume types (configMap, secret, emptyDir, projected, downwardAPI, persistentVolumeClaim, ephemeral, csi). A rejection names each failing field. PSA judges Pods, so a Deployment in an enforcing namespace is created happily and its ReplicaSet reports `FailedCreate`; existing Pods are not evicted by a new label. Namespaces without labels are `privileged`.

### Admission controllers

After authentication and authorization, an admission controller can **mutate** an object (add defaults, inject fields) or **validate** it (accept or reject); mutating plugins run first, then schema validation, then validating plugins, and one rejection fails the request. Read requests skip admission.

Plugins run inside the API server and are switched with flags in `/etc/kubernetes/manifests/kube-apiserver.yaml`:

```yaml
    - --enable-admission-plugins=NodeRestriction
    # --disable-admission-plugins=... removes one of the defaults
```

`--enable-admission-plugins` is added to the built-in default set, it does not replace it. Defaults you meet most: `NamespaceLifecycle` (no new objects in a terminating or missing namespace, protects `default` and `kube-system` from deletion), `LimitRanger` (applies default requests and limits and enforces min/max), `ResourceQuota` (rejects objects over quota), `ServiceAccount`, `DefaultStorageClass`, `PodSecurity`, and the webhook plugins that call your own services. kubeadm adds `NodeRestriction`, which limits a kubelet to its own Node object and the Pods bound to it. A misspelled plugin name stops the API server from starting; saving the manifest restarts it within a minute. For rules without running a webhook, `ValidatingAdmissionPolicy` evaluates CEL expressions in the API server; the extension module covers it in depth.

### Exam traps

- Renewing certificates and forgetting to restart the static Pods, or to refresh `~/.kube/config` from `admin.conf`.
- Touching `/etc/kubernetes/pki` by hand: write new keys and certificates elsewhere (`/root`, `/opt/answers`).
- A CSR with the wrong `signerName` or `usages`, or approving and stopping: without a binding the user gets `403`.
- Expecting `--embed-certs` to be on by default, or editing the wrong kubeconfig (`--kubeconfig` versus `KUBECONFIG`).
- Setting `runAsNonRoot: true` without a numeric `runAsUser` on an image that runs as root.
- Putting `fsGroup`, `capabilities` or `readOnlyRootFilesystem` at the wrong level: the field is unknown and the manifest is rejected.
- Labelling a namespace `warn` and thinking it protects anything; only `enforce` rejects.
- Fixing a restricted namespace by weakening the label when the task says to fix the workload.

### Do it fast

```bash
kubeadm certs check-expiration
openssl x509 -in FILE -noout -subject -issuer -dates -ext subjectAltName
kubeadm certs renew all
openssl genrsa -out U.key 2048 && openssl req -new -key U.key -out U.csr -subj "/CN=U/O=G"
k certificate approve|deny NAME
k get csr NAME -o jsonpath='{.status.certificate}' | base64 -d > U.crt
k config set-credentials|set-cluster|set-context|use-context --kubeconfig=FILE
k -n NS create token SA --duration=1h
k label ns NS pod-security.kubernetes.io/enforce=restricted
k exec POD -- id
k explain pod.spec.containers.securityContext
grep admission /etc/kubernetes/manifests/kube-apiserver.yaml
```

Doc pages to search: "PKI certificates and requirements", "Certificate Management with kubeadm", "Certificates and Certificate Signing Requests", "Configure a Pod to Use a Service Account", "Configure a Security Context for a Pod or Container", "Pod Security Admission", "Pod Security Standards" and "Admission Controllers Reference".
