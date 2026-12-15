### Authentication versus authorization

Every request to the API server passes three gates in order: **authentication** (who are you?), **authorization** (may you do this?) and **admission** (is the object acceptable, should it be changed?). A failure at the first gate is `401 Unauthorized`; a failure at the second is `403 Forbidden`. RBAC lives in the second gate. The API server is started with `--authorization-mode=Node,RBAC` on a kubeadm cluster: the Node authorizer handles kubelets, RBAC handles everyone else.

Kubernetes has **no User object**. A user is whatever the authenticator says it is: the `CN` of a client certificate becomes the user name, each `O` in the certificate becomes a group, and an OIDC token or a ServiceAccount token yields its own name. Because there is nothing to create, you cannot "add a user" with `kubectl create user`; you give someone credentials the API server will accept, then bind permissions to that name.

```text
 request --> authentication --> authorization (Node, RBAC) --> admission --> etcd
              401 if unknown     403 if no rule allows          mutate/validate

 RBAC: subject --(RoleBinding / ClusterRoleBinding)--> Role / ClusterRole --> verbs on resources
        jane                      read-pods (ns dev)           pod-reader     get,list,watch pods
```

RBAC is **additive only**: there are allow rules and nothing else. No rule means no access, and you cannot write a deny. Two guards stop privilege escalation: you cannot create or update a Role that grants something you do not hold yourself, and you cannot bind a role unless you already hold all its permissions or have the `bind` verb on it. Those two exceptions are verbs you can grant on `roles` and `clusterroles`: `escalate` lets someone write a role that exceeds their own rights, and `bind` lets them create bindings to a role they do not fully hold.

### Roles and ClusterRoles

A **Role** is a list of rules inside one namespace. A **ClusterRole** has the same rules but no namespace, and is used for three things: permissions on cluster-scoped resources (nodes, PersistentVolumes, namespaces), permissions on non-resource URLs such as `/healthz`, and a reusable rule set that you attach per namespace.

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: pod-reader
  namespace: dev
rules:
- apiGroups: [""]
  resources: ["pods", "pods/log"]
  verbs: ["get", "list", "watch"]
- apiGroups: ["apps"]
  resources: ["deployments"]
  verbs: ["get"]
  resourceNames: ["web"]
```

Each rule combines `apiGroups` (the empty string is the core group: Pods, Services, ConfigMaps, Secrets, Nodes; `apps` holds Deployments, `batch` Jobs), `resources`, optional `resourceNames` and `verbs`. The verbs are `get`, `list`, `watch`, `create`, `update`, `patch`, `delete`, `deletecollection`, and `*` for all. **Subresources** are separate resources: reading logs needs `pods/log`, `kubectl exec` needs `create` on `pods/exec`, scaling a Deployment needs `deployments/scale`. Having `pods` does not give you `pods/log`.

`resourceNames` narrows a rule to named objects. It cannot restrict `create` (the name is not known yet), and `list` or `watch` only work when the client filters by that name. Find the right group and plural with `k api-resources -o wide`, which also prints each resource's verbs.

### Bindings and subjects

A rule set does nothing until a binding connects it to **subjects**. A **RoleBinding** grants a Role, or a ClusterRole, inside the binding's own namespace. A **ClusterRoleBinding** grants a ClusterRole in every namespace and on cluster-scoped resources.

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: read-pods
  namespace: dev
subjects:
- kind: User
  name: jane
  apiGroup: rbac.authorization.k8s.io
- kind: ServiceAccount
  name: robot
  namespace: dev
roleRef:
  kind: Role
  name: pod-reader
  apiGroup: rbac.authorization.k8s.io
```

Four built-in ClusterRoles cover most needs, and you can read exactly what they contain with `k describe clusterrole view`:

| ClusterRole | What it allows |
|---|---|
| `cluster-admin` | everything, everywhere (with a ClusterRoleBinding); inside one namespace when used from a RoleBinding |
| `admin` | read and write almost all namespaced objects, including Secrets, Roles and RoleBindings; cannot change ResourceQuotas or the namespace itself |
| `edit` | read and write most namespaced objects including Secrets, but not Roles or RoleBindings |
| `view` | read most namespaced objects, but not Secrets, Roles or RoleBindings |

Subjects are `User`, `Group` or `ServiceAccount`; a ServiceAccount subject needs its `namespace`. ServiceAccounts also belong to automatic groups: `system:serviceaccounts` (all) and `system:serviceaccounts:<namespace>`. Two rules matter most:

- A **RoleBinding that points at a ClusterRole** gives those rules only inside the binding's namespace. This is the standard way to reuse the built-in `view`, `edit` and `admin` ClusterRoles per namespace.
- `roleRef` is **immutable**. To point a binding at a different role you delete and recreate it.

The imperative forms are fastest on the exam:

```bash
k -n dev create role pod-reader --verb=get,list,watch --resource=pods,pods/log
k -n dev create role web-get --verb=get --resource=deployments.apps --resource-name=web
k create clusterrole node-viewer --verb=get,list,watch --resource=nodes
k -n dev create rolebinding read-pods --role=pod-reader --user=jane --serviceaccount=dev:robot
k -n dev create rolebinding dev-view --clusterrole=view --group=dev-team
k create clusterrolebinding see-nodes --clusterrole=node-viewer --user=jane
```

Write `deployments.apps` (resource.group) when the resource is outside the core group. `--serviceaccount` takes `namespace:name`.

**Worked example: let `jane` read Pods and their logs in `dev`, nothing else.** Mechanism: the Role names the permission, the RoleBinding attaches it to a subject inside one namespace; with no binding there is nothing to allow. Create both, then prove the yes and the no:

```bash
k -n dev create role pod-reader --verb=get,list,watch --resource=pods,pods/log
k -n dev create rolebinding read-pods --role=pod-reader --user=jane
k -n dev get role,rolebinding
NAME                                       CREATED AT
role.rbac.authorization.k8s.io/pod-reader  2026-12-15T09:00:00Z
NAME                                                  ROLE              AGE
rolebinding.rbac.authorization.k8s.io/read-pods       Role/pod-reader   3s

k auth can-i get pods --subresource=log -n dev --as jane      # yes
k auth can-i delete pods -n dev --as jane                     # no
k auth can-i list pods -n prod --as jane                      # no (the binding is namespaced)
```

The three answers are the verification: allowed verb, denied verb, other namespace. If `can-i` says `no` for something that should work, run `k -n dev describe rolebinding read-pods` and read the Subjects and Role lines.

### Testing with kubectl auth can-i

`kubectl auth can-i VERB RESOURCE` asks the API server whether an action is allowed and prints `yes` or `no` (exit code 1 for no). As an administrator you can ask on behalf of someone else with impersonation:

```bash
k auth can-i list pods -n dev --as jane
k auth can-i get pods --subresource=log -n dev --as jane
k auth can-i create deployments -n dev --as system:serviceaccount:dev:robot
k auth can-i --list -n dev --as jane
k auth whoami
```

For a ServiceAccount the user name is `system:serviceaccount:<namespace>:<name>`. Add `--as-group` to test group membership. `--list` prints Resources, Non-Resource URLs, Resource Names and Verbs: the effective rules in that namespace, including defaults every authenticated user receives. A real denial reads `pods is forbidden: User "jane" cannot list resource "pods" in API group "" in the namespace "dev"`, which names the user, verb, resource, group and namespace to fix.

### ServiceAccounts and tokens

A **ServiceAccount** is the identity of a workload. Each namespace gets a `default` ServiceAccount, and a Pod that names none uses it. It has no rights beyond what every authenticated identity gets, so grant permissions to a dedicated ServiceAccount and set `spec.serviceAccountName` in the Pod template. A Pod's ServiceAccount cannot be changed on a running Pod; edit the Deployment template and the Pods are replaced.

Since v1.24 no token Secret is created automatically. A Pod receives a **projected token**: short-lived, bound to the Pod and an audience, refreshed by the kubelet, mounted at `/var/run/secrets/kubernetes.io/serviceaccount/`. To get a token for use outside a Pod:

```bash
k -n dev create sa robot
k -n dev create token robot --duration=30m
```

A long-lived token needs a Secret of type `kubernetes.io/service-account-token` with the annotation `kubernetes.io/service-account.name`; avoid it unless a task asks. To keep a workload from holding any API credential, set `automountServiceAccountToken: false` on the ServiceAccount or in the Pod spec. The Pod spec wins when both are set.

**Worked example: a Deployment that lists Pods in its own namespace.** Task: Deployment `watcher` in `ops` must run `kubectl get pods` against the API. Create the identity, grant it the rights, point the Pods at it, prove it:

```bash
k -n ops create sa watcher
k -n ops create role pod-lister --verb=list --resource=pods
k -n ops create rolebinding watcher-lists --role=pod-lister --serviceaccount=ops:watcher
k -n ops set serviceaccount deploy/watcher watcher
k -n ops rollout status deploy/watcher
k auth can-i list pods -n ops --as system:serviceaccount:ops:watcher     # yes
k -n ops get pod -l app=watcher -o jsonpath='{.items[0].spec.serviceAccountName}'
watcher
```

The Pods are replaced because the ServiceAccount is part of the template. If the logs still show `pods is forbidden: User "system:serviceaccount:ops:default"`, the Pods are not yet on the new ServiceAccount. Do not bind the `default` ServiceAccount: every workload in the namespace shares it.

### Adding a user with a CSR

The cluster CA signs client certificates, so a person gets an identity through a **CertificateSigningRequest**. The c03-security module owns the full walk-through (openssl, approval, a worked onboarding with output); this is the RBAC-side summary. Your job here is the second half: an identity is only a login until a binding names it.

```yaml
apiVersion: certificates.k8s.io/v1
kind: CertificateSigningRequest
metadata:
  name: jane
spec:
  request: <base64 -w0 jane.csr>
  signerName: kubernetes.io/kube-apiserver-client
  usages: ["client auth"]
  expirationSeconds: 86400
```

`jane.csr` comes from `openssl req -new -key jane.key -subj "/CN=jane/O=dev-team"`: `CN` is the user, each `O` a group. `signerName` and `usages` are required; `expirationSeconds` is optional (minimum 600). Then:

```bash
k certificate approve jane
k get csr jane -o jsonpath='{.status.certificate}' | base64 -d > jane.crt
k config set-credentials jane --client-certificate=jane.crt --client-key=jane.key --embed-certs=true --kubeconfig=jane.kubeconfig
```

```bash
k config set-cluster cka --server=https://SERVER:6443 --certificate-authority=/etc/kubernetes/pki/ca.crt --embed-certs=true --kubeconfig=jane.kubeconfig
k config set-context jane@cka --cluster=cka --user=jane --kubeconfig=jane.kubeconfig
k config use-context jane@cka --kubeconfig=jane.kubeconfig
```

 The certificate field stays empty until the request is approved and issued (`Approved,Issued`). With no binding every request still returns `403`: bind the user or the group (the `O` value) to a role. Check order for "my new user fails": `Unauthorized` means the identity (certificate, CA, kubeconfig); `Forbidden` means a missing binding.

### Aggregated ClusterRoles

A ClusterRole with an `aggregationRule` has no rules of its own: a controller fills its `rules` from every ClusterRole whose labels match one of its selectors. The built-in `admin`, `edit` and `view` roles work this way, using labels such as `rbac.authorization.k8s.io/aggregate-to-view: "true"`. A CRD author adds a small ClusterRole with that label and the new resource becomes visible to everyone who holds `view`. Never edit `rules` on an aggregated role: the controller overwrites them.

### Exam traps

- Forgetting `-n`: a Role and RoleBinding must sit in the namespace where access is wanted.
- Using the wrong apiGroup: Deployments are in `apps`, so `apiGroups: [""]` silently grants nothing.
- Missing the subresource: `pods` does not cover `pods/log` or `pods/exec`.
- A ServiceAccount subject without `namespace`, or `--serviceaccount=name` without `ns:` (kubectl then errors out and creates nothing).
- Expecting a RoleBinding to a ClusterRole to work cluster-wide, or a Role to grant a cluster-scoped resource.
- Testing as admin: cluster-admin answers `yes` to everything, so always add `--as`.
- Editing `roleRef` in place; delete and recreate instead.
- Approving a CSR and stopping: no binding means no access. Also check the usages and that `signerName` is exact.

### Do it fast

```bash
k -n NS create role NAME --verb=... --resource=...
k create clusterrole NAME --verb=... --resource=...
k -n NS create rolebinding NAME --role|--clusterrole=... --user|--group|--serviceaccount=ns:name
k create clusterrolebinding NAME --clusterrole=... --user=...
k auth can-i VERB RESOURCE -n NS --as USER      # --list for everything
k -n NS create token SA --duration=1h
k certificate approve NAME
k explain role.rules --recursive
k get clusterrolebindings -o wide    # who holds which ClusterRole
k describe clusterrole NAME           # the effective rules of a role
```

Doc pages to search: "Using RBAC Authorization", "Managing Service Accounts" and "Certificates and Certificate Signing Requests" (the page with the full user walk-through).
