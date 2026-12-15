### What a NetworkPolicy is, and what enforces it

By default every Pod in a cluster can talk to every other Pod, in any namespace, on any port. A **NetworkPolicy** is how you narrow that. It is a namespaced object that selects a group of Pods and lists the connections those Pods may accept (ingress) or open (egress). Everything else for the selected Pods is dropped.

The API server only stores the object. Enforcement is the job of the **CNI plugin** (or a companion agent). If the network plugin does not implement policies, you can create NetworkPolicy objects without any error and nothing will ever be blocked. In the lab cluster kindnet enforces them; on the exam, assume the plugin does, but remember the failure mode when a policy "does nothing".

A policy works at layers 3 and 4: IPs, Pod and namespace labels, TCP, UDP and SCTP ports. It cannot match HTTP paths, hostnames or users.

### Isolation and additive rules

Two rules explain almost every question.

1. **A Pod is open until a policy selects it.** A Pod that no policy selects accepts and sends everything. As soon as one policy selects it for a direction, that direction is *isolated*: only what some policy explicitly allows gets through.
2. **Policies only allow, and they add up.** There is no deny rule and no ordering. For an isolated direction the allowed traffic is the union of the rules of all policies that select the Pod. Adding a policy can therefore only widen what is allowed, except for the very first policy that isolates a Pod.

Directions are independent. A Pod can be isolated for ingress and wide open for egress. A connection needs permission at both ends: the source's egress must allow it (if the source is isolated for egress) and the destination's ingress must allow it (if the destination is isolated for ingress). Reply packets of an allowed connection are allowed automatically.

Which directions a policy isolates is set by `policyTypes`. If you leave it out, Kubernetes infers it: `Ingress` is always included, `Egress` only when the policy has an `egress:` section. So a policy that wants to isolate egress with no egress rules must say `policyTypes: [Egress]` explicitly.

```text
no policy selects Pod  -->  all traffic allowed
policy selects Pod     -->  only what some policy lists is allowed (union of all rules)
```

### Anatomy of a policy

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: api-allow
  namespace: shop
spec:
  podSelector:            # who is protected: Pods in THIS namespace
    matchLabels:
      app: api
  policyTypes: [Ingress]
  ingress:
  - from:
    - podSelector:
        matchLabels:
          role: frontend
    ports:
    - protocol: TCP
      port: 8080
```

`spec.podSelector` picks the protected Pods from the policy's own namespace; an empty selector (`{}`) picks all of them. Under `ingress` each rule has `from` (sources) and `ports`; under `egress` each rule has `to` and `ports`. Within a rule the traffic must match a `from`/`to` item **and** a port (when both are given). A rule with no `from` allows all sources on the listed ports, and a rule with no `ports` allows all ports.

Worked example: only Pods labelled `role=frontend` in namespace `shop` may reach `app=api` Pods on TCP 8080. Apply the policy above, then prove both sides: a `role=frontend` client gets the page, a Pod without the label times out (`wget -T 2`). A refusal would mean the policy is not the problem.

Two special shapes are worth memorising: `ingress: [{}]` (one empty rule) allows everything in, while no `ingress` field at all, or `ingress: []`, allows nothing in.

### Selecting peers: AND versus OR

A `from` or `to` list holds items, and each item is one of three kinds: `podSelector`, `namespaceSelector` or `ipBlock`.

- `podSelector` alone: matching Pods in the **policy's own** namespace.
- `namespaceSelector` alone: **all** Pods in the matching namespaces.
- `podSelector` and `namespaceSelector` together in **one** item: Pods that match the Pod selector **and** live in a matching namespace.

AND: one item with two keys. Only `role=ci` Pods in `team=build` namespaces.

```yaml
- from:
  - namespaceSelector:
      matchLabels: {team: build}
    podSelector:
      matchLabels: {role: ci}
```

OR: two items, each with one key. Every Pod in `team=build` namespaces, plus `role=ci` Pods in the policy's own namespace.

```yaml
- from:
  - namespaceSelector:
      matchLabels: {team: build}
  - podSelector:
      matchLabels: {role: ci}
```

The only difference is a dash. Count the dashes before the selector keys: the items in a list are alternatives, the keys inside one item are all required.

Worked example: the database in `data` must accept only `app=billing` Pods that run in namespace `finance`. Use one item with both selectors, with the namespace matched by its automatic name label: `namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: finance}}` and `podSelector: {matchLabels: {app: billing}}`, under the same dash. A `billing` Pod in any other namespace, and any other Pod in `finance`, are both blocked.

Namespaces are matched by their labels. Every namespace carries the automatic label `kubernetes.io/metadata.name=<its name>`, so you can select one by name without labelling it. Any other label, such as `team=build`, only exists if somebody put it there with `kubectl label ns`.

### Ports, ranges and ipBlock

```yaml
ports:
- protocol: UDP        # TCP is the default
  port: 53
- port: 8081
  endPort: 8089        # a range, 8081 through 8089; the port must be a number
```

`port` may be a number or the name of a container port. The port always means the **Pod's** port, not a Service port: policies are evaluated on Pod addresses after the Service has translated the destination.

`ipBlock` matches by address and is meant for things outside the Pod network, because Pod IPs change.

```yaml
- ipBlock:
    cidr: 10.20.0.0/16
    except:
    - 10.20.5.0/24     # must sit inside the cidr
```

An `ipBlock` stands alone in its item; it cannot share an item with a selector.

Three practical caveats come with this. First, traffic from a Pod's own node (such as kubelet probes) is allowed by most network plugins whatever the policy says, so a default-deny does not break health checks. Second, `ipBlock` is unreliable for Pod addresses: they change, and a plugin may match a Pod's IP before or after Service translation differently, so use selectors for anything inside the cluster. Third, a named port such as `port: web` is resolved against each selected Pod's container port names, so it only works when the Pods really declare that name.

One policy may also carry both an `ingress` and an `egress` section. Write `policyTypes: [Ingress, Egress]` and give each direction its own rules; the two halves are independent, like two separate policies in one object.

### Default deny and DNS

Worked example: lock namespace `shop` completely, yet keep `client` able to call `web` by name. That takes three policies: `default-deny` (above), an egress policy on `client` that allows DNS (below) plus TCP 80 to `app=web`, and an ingress policy on `web` that allows `client`. Both ends need permission: forgetting the ingress half on `web` is the commonest miss.

The standard starting point for a locked-down namespace is a policy that selects every Pod and allows nothing.

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
  namespace: shop
spec:
  podSelector: {}
  policyTypes: [Ingress, Egress]
```

Then you add allow policies on top. The trap in the egress half is DNS. Pods find Services by name through CoreDNS, which runs in `kube-system`. Once egress is isolated, name lookups are dropped too, and every `curl http://web` fails with "bad address" while the IP would still work. Allow DNS explicitly, over UDP and TCP:

```yaml
spec:
  podSelector: {}
  policyTypes: [Egress]
  egress:
  - to:
    - namespaceSelector:
        matchLabels:
          kubernetes.io/metadata.name: kube-system
      podSelector:
        matchLabels:
          k8s-app: kube-dns
    ports:
    - {protocol: UDP, port: 53}
    - {protocol: TCP, port: 53}
```

Note that this is one item with both selectors (AND). Writing only a `podSelector` there would look for `kube-dns` Pods in the policy's own namespace and match nothing.

### Testing and inspecting

Always prove a policy with real traffic from a Pod that should pass and one that should not, then read the objects.

```bash
k get netpol -n shop                      # NAME  POD-SELECTOR  AGE
k describe netpol api-allow -n shop       # shows the rules in plain words
k get ns --show-labels
k exec -n shop client -- wget -qO- -T 2 http://api:8080
k exec -n shop client -- nc -z -w 2 api 8080 && echo open
```

The `-T 2` and `-w 2` timeouts matter: dropped packets give no refusal, so without a timeout the command hangs. A blocked connection times out; a connection refused means the packet got through and nothing listens. If a new policy seems to do nothing, check in order: the labels on the Pods, the labels on the namespace, `policyTypes`, and whether a second policy already allows the traffic.

### Exam traps

- A leading dash turns AND into OR. Read the indentation of `namespaceSelector` and `podSelector` twice.
- A bare `podSelector` in `from` or `to` never reaches another namespace.
- A default-deny egress policy silently breaks DNS. Add the kube-system rule for UDP and TCP 53.
- Policies do not deny. If traffic is still allowed, another policy or rule allows it; removing the wrong one is the only way to close it.
- A policy with only `ingress` rules does not touch egress, and the reverse. Write `policyTypes` when in doubt.
- Namespace labels you assume (`team=a`) may not exist. `kubernetes.io/metadata.name` always does.
- Use the Pod's container port, not the Service port.
- A policy is created in a namespace and protects Pods only there. A policy in the wrong namespace is valid and useless.

### Do it fast

There is no imperative `kubectl create networkpolicy`, so you write YAML. On the exam search the docs for **"Network Policies"** and copy the sample from the page, then trim it. A workable routine:

```bash
k get pods -n shop --show-labels
k get ns --show-labels
k label ns data team=data
vi np.yaml && k apply -f np.yaml
k get netpol -n shop
k exec -n shop client -- wget -qO- -T 2 http://api:8080
```

Verify one passing and one failing path every time, and remember that `k describe netpol` is the fastest way to see what a policy really says.
