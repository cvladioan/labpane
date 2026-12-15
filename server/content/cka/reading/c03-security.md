### The cluster PKI

A kubeadm cluster is held together by TLS certificates, and nearly all of them live in `/etc/kubernetes/pki` on a control plane node. The mechanism is simple: every component proves who it is with a certificate, and the other side checks that certificate against a **certificate authority** (CA) it trusts. kubeadm makes three separate CAs, so three trust domains:

```text
 ca.crt / ca.key                    etcd/ca.crt                 front-proxy-ca.crt
 (cluster CA)                       (etcd CA)                   (aggregation CA)
   |                                  |                           |
   +-- apiserver.crt (serving)        +-- etcd/server.crt         +-- front-proxy-client.crt
   +-- apiserver-kubelet-client.crt   +-- etcd/peer.crt
   +-- admin.conf, controller-manager +-- etcd/healthcheck-client.crt
   |   .conf, scheduler.conf (embedded)  +-- apiserver-etcd-client.crt
   +-- every user cert you sign via a CSR

 sa.key / sa.pub: not a certificate, the key pair behind ServiceAccount tokens
```

The serving certificate `apiserver.crt` needs SANs for every name or IP clients use (node name, `kubernetes.default.svc`, the first Service IP, the control plane endpoint). `apiserver-kubelet-client.crt` is the identity the API server shows a kubelet (logs, exec); `apiserver-etcd-client.crt` is its login to etcd and comes from the **etcd CA**, not the cluster CA. The front-proxy CA serves the aggregation layer (metrics-server). `sa.key` and `sa.pub` sign and verify ServiceAccount tokens.

Other identities are not in that directory. `admin.conf`, `super-admin.conf` (a break-glass administrator, kubeadm 1.29 and later), `controller-manager.conf` and `scheduler.conf` under `/etc/kubernetes` embed their own client certificates, and `kubelet.conf` points at the kubelet's certificate in `/var/lib/kubelet/pki/`, which the kubelet rotates itself (`rotateCertificates: true`).

Leaf certificates are valid for one year, the three CAs for ten: a cluster nobody upgrades breaks about a year after `kubeadm init`. 

### Reading and renewing certificates

Renewal mechanics live in the kubeadm module ("Certificates: expiry and renewal"); here you read certificates. `kubeadm certs check-expiration` is the fast overview. Each row is a certificate (or a kubeconfig that embeds one) with its expiry, the time left and the CA that signed it; a second table lists the CAs.

```bash
kubeadm certs check-expiration
CERTIFICATE                EXPIRES                  RESIDUAL TIME   CERTIFICATE AUTHORITY   EXTERNALLY MANAGED
admin.conf                 Nov 02, 2027 09:14 UTC   364d            ca                      no
apiserver                  Nov 02, 2027 09:14 UTC   364d            ca                      no
apiserver-etcd-client      Nov 02, 2027 09:14 UTC   364d            etcd-ca                 no
```

For one file, or files that are not kubeadm's own, ask openssl (`-noout` suppresses the PEM dump):

```bash
openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -subject -issuer -dates
openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -ext subjectAltName
openssl x509 -in /etc/kubernetes/pki/ca.crt -noout -checkend 86400   # will it expire within a day?
```

`-enddate` prints only `notAfter=...`; `-checkend SECONDS` tests validity that many seconds ahead and sets the exit code (1 means expired by then). The essentials of renewal: `kubeadm certs renew apiserver` (one) or `kubeadm certs renew all` (every leaf certificate and embedded kubeconfig) rewrites files but never touches the CAs, and the running static Pods keep the old certificate in memory until they restart, so restart them yourself and refresh `~/.kube/config` from `admin.conf`.

**Worked example: audit a directory of certificates.** A ticket says "tell me which certificate in this backup expires first". Loop over the files, print name and date, then turn the dates into epoch seconds so the sort is numeric (a text sort would put `Apr` before `Jan` whatever the year):

```bash
cd /root/sec/pki-audit
for f in $(find . -name '*.crt' | sort); do echo "$f $(openssl x509 -in $f -noout -enddate)"; done | tee /opt/answers/expiry.txt
./apiserver.crt notAfter=Jul  3 08:00:11 2027 GMT
./etcd/peer.crt notAfter=Dec 15 08:00:12 2027 GMT
./front-proxy-client.crt notAfter=Apr  4 08:00:12 2027 GMT

while read -r n e; do echo "$(date -d "${e#notAfter=}" +%s) $n"; done < /opt/answers/expiry.txt | sort -n | head -1
1806825612 ./front-proxy-client.crt     # earliest expiry first
```

 For `x509: certificate is valid for 10.96.0.1, not 10.0.0.50`, print the SANs: the missing name is the fix.

### Adding a user with a CSR and a kubeconfig

The RBAC module owns the Roles and bindings; this module owns the certificate flow. Kubernetes has no User object, so a person exists only as a certificate the cluster CA signed: the `CN` becomes the user name and each `O` a group. The CertificateSigningRequest (CSR) object is how the cluster CA signs on request, and the kube-controller-manager does the signing once an admin approves.

```text
 user host                     API server / admin                     result
 openssl genrsa  -> noor.key
 openssl req     -> noor.csr  -->  CSR object (Pending)
                                   k certificate approve noor  -->  controller-manager signs
                                   .status.certificate  <-- base64 certificate
 noor.crt + noor.key + ca.crt  --> kubeconfig  -->  authenticated as noor, groups [release]
                                                    but still 403 until a RoleBinding names noor or release
```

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

`signerName` and `usages` are required, and for a user certificate they are exactly the values above. `expirationSeconds` asks for a shorter lifetime than the default (the signer caps it at one year); the minimum is 600. There is no `kubectl create csr`; write the manifest. Then decide and collect:

```bash
k get csr                                  # CONDITION: Pending
k certificate approve noor                 # or: k certificate deny noor
k get csr noor -o jsonpath='{.status.certificate}' | base64 -d > noor.crt
```

The certificate field stays empty until the request is approved and issued (`Approved,Issued`); a denied request never gets one. Issued requests are garbage-collected after about an hour, so save the certificate at once. Read the subject before approving: `O=system:masters` is cluster-admin, so deny it.

**Worked example: onboard `noor`, read-only in namespace `web`.** After the commands above:

```bash
k get csr
NAME   AGE   SIGNERNAME                            REQUESTOR    REQUESTEDDURATION   CONDITION
noor   9s    kubernetes.io/kube-apiserver-client   kubernetes-admin   2h            Approved,Issued

k config set-credentials noor --client-certificate=noor.crt --client-key=noor.key --embed-certs=true --kubeconfig=noor.kubeconfig
k config set-cluster lab --server=https://10.0.0.5:6443 --certificate-authority=/etc/kubernetes/pki/ca.crt --embed-certs=true --kubeconfig=noor.kubeconfig
k config set-context noor@lab --cluster=lab --user=noor --namespace=web --kubeconfig=noor.kubeconfig
k config use-context noor@lab --kubeconfig=noor.kubeconfig

k --kubeconfig=noor.kubeconfig auth whoami          # Username noor, Groups [release system:authenticated]
k --kubeconfig=noor.kubeconfig get pods             # Error ... User "noor" cannot list resource "pods" ... in the namespace "web"
k -n web create rolebinding release-view --clusterrole=view --group=release
k --kubeconfig=noor.kubeconfig get pods             # now lists
```

The first 403 is expected: authentication worked, authorization had nothing to allow. Verify as admin with `k auth can-i list pods -n web --as noor --as-group release`.

### Kubeconfig structure and ServiceAccount tokens

A kubeconfig has three lists and a pointer. `clusters` hold a server URL and CA; `users` hold credentials (a certificate and key, or a `token`); `contexts` pair one cluster, one user and optionally a default namespace; `current-context` says which pair is active.

```bash
k config get-contexts                 # the * marks the current one
k config set-context --current --namespace=web
```

Without `--embed-certs` the file stores paths, so it breaks when copied elsewhere. `KUBECONFIG=a:b` merges several files (the first file to set a value wins) and `kubectl config view --flatten` writes the merge as one self-contained file.

**ServiceAccount tokens** are the credential for workloads, covered in the RBAC module. A token is a signed JWT (three base64url parts joined by dots) and the API server trusts it because `sa.pub` verifies the signature. The payload is the part worth reading:

```bash
k -n web create sa ci
k -n web create token ci --duration=2h --audience=https://kubernetes.default.svc > ci.token
cut -d. -f2 ci.token | tr '_-' '/+' | base64 -d 2>/dev/null; echo
{"aud":["https://kubernetes.default.svc"],"exp":1797330000,"iat":1797322800,"iss":"https://kubernetes.default.svc.cluster.local","sub":"system:serviceaccount:web:ci", ...}
```

`aud` is the audience the token is meant for, `sub` is the identity RBAC sees, and `exp` minus `iat` is the lifetime (7200 seconds here). `base64 -d` may warn about missing `=` padding; pad with `=` if the JSON is cut. Inside a Pod the kubelet projects a token that it refreshes, and you can ask for your own audience and lifetime; `automountServiceAccountToken: false` in the Pod spec removes the default mount, and the Pod value beats the ServiceAccount's:

```yaml
spec:
  automountServiceAccountToken: false
  volumes:
  - name: api-token
    projected:
      sources:
      - serviceAccountToken:
          path: token
          audience: vault
          expirationSeconds: 900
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

`runAsNonRoot: true` only checks, it never picks a user: if the image runs as root and you set no non-zero `runAsUser`, the container fails with `CreateContainerConfigError` ("image will run as root"). With a read-only root file system an application that writes to `/tmp` crashes with "Read-only file system"; mount an `emptyDir` there.

**Worked example: harden `scribe`.** Task: run as UID 2500, group 3500, give volume files to group 4500, no writes except to `/data`. The kubelet sets the process UID/GID and, on supported volumes, hands group ownership to `fsGroup`.

```yaml
spec:
  securityContext: {runAsUser: 2500, runAsGroup: 3500, fsGroup: 4500}
  containers:
  - name: scribe
    image: busybox:1.37
    command: ["sleep", "3600"]
    securityContext: {readOnlyRootFilesystem: true, allowPrivilegeEscalation: false}
    volumeMounts: [{name: data, mountPath: /data}]
  volumes:
  - name: data
    emptyDir: {}
```

```bash
k exec scribe -- id
uid=2500 gid=3500 groups=3500,4500
k exec scribe -- ls -ld /data
drwxrwsrwx    2 root     4500          4096 Dec 15 09:00 /data
k exec scribe -- touch /etc/x
touch: /etc/x: Read-only file system
```

Verify: user and groups, group owner of the volume, a refused write elsewhere.

### Pod Security Admission

Pod Security Admission (PSA) is a built-in admission plugin that judges every Pod against three standards, chosen **per namespace by labels**:

- `privileged`: no restrictions.
- `baseline`: blocks known escalations: privileged containers, host namespaces (`hostNetwork`, `hostPID`, `hostIPC`), `hostPath` volumes, host ports, extra capabilities beyond a short default list.
- `restricted`: current hardening practice, on top of baseline.

Each label is `pod-security.kubernetes.io/<mode>: <level>` with a mode of `enforce` (reject the Pod), `audit` (record an audit annotation, accept) or `warn` (accept, print a warning to the user). Modes can be combined, and an optional `<mode>-version` label (such as `v1.37` or `latest`) pins which release of the standard applies.

```bash
k label ns web pod-security.kubernetes.io/enforce=baseline pod-security.kubernetes.io/warn=restricted
k label --dry-run=server --overwrite ns web pod-security.kubernetes.io/enforce=restricted   # warns about existing Pods
```

`restricted` demands: `allowPrivilegeEscalation: false`; `runAsNonRoot: true` and no UID 0; `seccompProfile.type` of `RuntimeDefault` or `Localhost`; capabilities dropped to `ALL` (only `NET_BIND_SERVICE` may be added back); no privileged, host namespaces or hostPath; and only safe volume types (configMap, secret, emptyDir, projected, downwardAPI, persistentVolumeClaim, ephemeral, csi). Namespaces without labels are `privileged`. PSA judges Pods, so a Deployment in an enforcing namespace is created happily while its ReplicaSet reports `FailedCreate`; existing Pods are not evicted by a new label.

**Worked example: a Deployment with no Pods in `payroll`.** The namespace enforces `restricted`:

```bash
k -n payroll get deploy,rs
NAME                   READY   UP-TO-DATE   AVAILABLE
deployment.apps/pay    0/1     0            0
NAME                        DESIRED   CURRENT   READY
replicaset.apps/pay-6d9f    1         0         0
k -n payroll describe rs pay-6d9f | grep -A2 FailedCreate
Warning  FailedCreate  ... pods "pay-6d9f-x" is forbidden: violates PodSecurity "restricted:latest": allowPrivilegeEscalation != false (container "app" must set ...), unrestricted capabilities (...), runAsNonRoot != true (...), seccompProfile (...)
```

Each clause names a field; fix the workload, not the label:

```yaml
    securityContext:
      allowPrivilegeEscalation: false
      runAsNonRoot: true
      runAsUser: 10001
      seccompProfile: {type: RuntimeDefault}
      capabilities: {drop: ["ALL"]}
```

Then `k -n payroll rollout status deploy/pay`. Safe rollout: add `warn=restricted` first, fix what it names, preview with the dry run, then `enforce`.

### Admission controllers

After authentication and authorization, an admission controller can **mutate** an object (add defaults, inject fields) or **validate** it (accept or reject). One rejection fails the request; read requests skip admission.

```text
request -> authn (401) -> authz (403) -> mutating plugins -> schema validation -> validating plugins -> etcd
                                         (defaults, injection)                    (PodSecurity, quota, webhooks, policies)
```

Plugins are switched with flags in `/etc/kubernetes/manifests/kube-apiserver.yaml`:

```yaml
    - --enable-admission-plugins=NodeRestriction
    # --disable-admission-plugins=... removes one of the defaults
```

`--enable-admission-plugins` is added to the built-in default set, it does not replace it. Defaults you meet most: `NamespaceLifecycle`, `LimitRanger` (default requests and limits), `ResourceQuota` (rejects objects over quota), `ServiceAccount`, `DefaultStorageClass`, `PodSecurity` and the webhook plugins. kubeadm adds `NodeRestriction`, which limits a kubelet to its own Node object and the Pods bound to it.

**Worked example: enable `DenyServiceExternalIPs`.** Append the plugin to the existing comma-separated value (`NodeRestriction,DenyServiceExternalIPs`) and save. The kubelet recreates the static Pod; `kubectl` fails for a short while. Wait, then verify:

```bash
crictl ps | grep apiserver                # new container, small AGE
k -n kube-system get pod -l component=kube-apiserver -o jsonpath='{.items[0].spec.containers[0].command}' | tr ',' '\n' | grep admission
```

A misspelled plugin name stops the API server from starting; then `crictl ps -a` and `crictl logs ID` show the reason, and the fix is the same file.

For rules without running a webhook, `ValidatingAdmissionPolicy` evaluates CEL in the API server. A policy says what to check, a binding says where it applies:

```yaml
apiVersion: admissionregistration.k8s.io/v1
kind: ValidatingAdmissionPolicy
metadata: {name: max-replicas}
spec:
  failurePolicy: Fail
  matchConstraints:
    resourceRules:
    - {apiGroups: ["apps"], apiVersions: ["v1"], operations: ["CREATE", "UPDATE"], resources: ["deployments"]}
  validations:
  - expression: "object.spec.replicas <= 5"
    message: "at most 5 replicas"
---
apiVersion: admissionregistration.k8s.io/v1
kind: ValidatingAdmissionPolicyBinding
metadata: {name: max-replicas}
spec:
  policyName: max-replicas
  validationActions: ["Deny"]
```

A policy without a binding does nothing.

### Exam traps

- Sorting expiry dates as text; convert to epoch seconds, or use `-checkend`.
- Renewing and forgetting to restart the static Pods (see the kubeadm module).
- Writing into `/etc/kubernetes/pki`: put new keys and certificates in `/root` or `/opt/answers`.
- A CSR with the wrong `signerName` or `usages`, or approving and stopping: without a binding the user gets `403`.
- Expecting `--embed-certs` to be on by default, or editing the wrong kubeconfig (`--kubeconfig` versus `KUBECONFIG`).
- Setting `runAsNonRoot: true` without a numeric `runAsUser` on an image that runs as root.
- `fsGroup` at container level, or `capabilities` and `readOnlyRootFilesystem` at Pod level: unknown field.
- Labelling a namespace `warn` and thinking it protects anything; only `enforce` rejects.

### Do it fast

```bash
kubeadm certs check-expiration
openssl x509 -in FILE -noout -subject -issuer -dates -ext subjectAltName
openssl genrsa -out U.key 2048 && openssl req -new -key U.key -out U.csr -subj "/CN=U/O=G"
k certificate approve|deny NAME
k get csr NAME -o jsonpath='{.status.certificate}' | base64 -d > U.crt
k config set-credentials|set-cluster|set-context|use-context --kubeconfig=FILE
k -n NS create token SA --duration=1h --audience=A
k label ns NS pod-security.kubernetes.io/enforce=restricted
k exec POD -- id
k explain pod.spec.containers.securityContext
grep admission /etc/kubernetes/manifests/kube-apiserver.yaml
```

Doc pages to search: "Certificates and Certificate Signing Requests", "PKI certificates and requirements", "Configure a Security Context for a Pod or Container", "Pod Security Admission", "Admission Controllers Reference", "Validating Admission Policy".
