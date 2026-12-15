### Three roles, three objects

Ingress packs everything into one object: which controller, which listener, which rules. The Gateway API (API group `gateway.networking.k8s.io`) splits that along the people who own each part:

- **Infrastructure provider** installs a controller and publishes a **GatewayClass**: "this is a kind of gateway you can ask for". It is cluster-scoped and names its controller in `spec.controllerName`.
- **Cluster operator** creates a **Gateway** from a class: the actual entry point, with its listeners (port, protocol, hostname) and a policy for which namespaces may attach routes.
- **Application developer** writes an **HTTPRoute** in their own namespace that attaches to a Gateway and says how requests map to Services.

The analogy people use: GatewayClass is to Gateway what StorageClass is to PersistentVolumeClaim. Routes and Gateways are separate objects with separate RBAC, so a developer can change routing without touching the listener, and an operator can restrict who may attach.

```
GatewayClass traefik (cluster)  <--  Gateway edge (infra): listener http :8000
                                          ^
                      HTTPRoute shop (parentRefs: edge) --> Service cart :80 --> Pods
```

In the lab cluster the class is `traefik` with `controllerName: traefik.io/gateway-controller`. The standard channel (v1 APIs) gives you GatewayClass, Gateway, HTTPRoute, GRPCRoute and ReferenceGrant. Check what is installed with `k api-resources --api-group=gateway.networking.k8s.io`.

### GatewayClass and Gateway

```bash
k get gatewayclass
NAME      CONTROLLER                      ACCEPTED   AGE
traefik   traefik.io/gateway-controller   True       3d
```

`ACCEPTED True` means the controller recognised the class and is working. A class whose `controllerName` matches no running controller stays without status, and every Gateway built on it is ignored.

A Gateway:

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: edge
  namespace: infra
spec:
  gatewayClassName: traefik
  listeners:
  - name: http
    protocol: HTTP
    port: 8000
    hostname: "*.example.test"
    allowedRoutes:
      namespaces:
        from: Same
```

Each listener has a unique `name`, a `port`, a `protocol` (HTTP, HTTPS, TLS, TCP, UDP), an optional `hostname` (a wildcard such as `*.example.test` is allowed) and `allowedRoutes`. A listener with `protocol: HTTPS` or `TLS` adds `tls` with `mode: Terminate` and a `certificateRefs` list pointing at a Secret. The port must be one the controller really listens on. **Lab quirk:** in this cluster that is **8000**, the container port behind Traefik's `web` entrypoint (the Traefik Service exposes it as port 80), so a listener on port 80 is not Programmed here. That is a property of this lab's controller, not of the Gateway API. On the exam, use whatever listener port the task states or the existing Gateway already uses, and if `Programmed` is False read its message before changing anything.

For HTTPS, store the certificate in a TLS Secret in the Gateway's namespace and name it in the listener:

```bash
k -n infra create secret tls shop-cert --cert=shop.crt --key=shop.key
```

```yaml
  - name: secure
    protocol: HTTPS
    port: 8443
    hostname: shop.example.test
    tls:
      mode: Terminate
      certificateRefs:
      - name: shop-cert
```

A missing Secret leaves the listener with `ResolvedRefs` False. In the lab, 8443 is Traefik's secure entrypoint, another controller-specific number.

`k get gateway` shows `CLASS`, `ADDRESS` and `PROGRAMMED`. `gatewayClassName` is a plain string in the Gateway spec, so a typo fails silently: nothing reconciles the Gateway and its status stays empty.

### HTTPRoute: attaching and routing

An HTTPRoute states **where it attaches** and **what it routes**:

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: shop
  namespace: infra
spec:
  parentRefs:
  - name: edge
    sectionName: http
  hostnames:
  - shop.example.test
  rules:
  - matches:
    - path:
        type: PathPrefix
        value: /cart
    backendRefs:
    - name: cart
      port: 80
```

`parentRefs` names the Gateway (add `namespace` if it lives elsewhere, and `sectionName` to pin one listener). `hostnames` must **intersect** the listener hostname, otherwise the route is not accepted: a listener for `*.example.test` accepts `shop.example.test` but not `shop.other.test`. Each rule has `matches` and `backendRefs`. A backendRef is a Service name and a `port`, the Service port, not the container port. A rule with no `matches` means "everything" (PathPrefix `/`).

Create the Gateway and route, then test from a Pod with the Host header, because there is no DNS for the names:

```bash
k run client --image=busybox:1.37 --command -- sleep 3600
k exec client -- wget -qO- -T 3 --header 'Host: shop.example.test' http://traefik.traefik.svc/cart
```

### Matches, filters and weights

Inside one match, path, headers, query parameters and method are **ANDed**. Several entries in the `matches` list are **ORed**. Path types: `Exact`, `PathPrefix` (matches whole path segments: `/api` matches `/api` and `/api/x`, not `/apix`) and `RegularExpression` (implementation-specific support).

```yaml
  rules:
  - matches:
    - headers:
      - name: x-canary
        value: "yes"
    backendRefs:
    - name: shop-v2
      port: 80
  - backendRefs:
    - name: shop-v1
      port: 80
      weight: 90
    - name: shop-v2
      port: 80
      weight: 10
```

When several rules match, the most specific wins: an Exact path beats a longer prefix, a longer prefix beats a shorter one, then a method match, then more header matches, then more query matches. Order in the file only breaks the final ties (older route first). Header matching is case-insensitive on the name.

`weight` shares traffic by ratio: 90 and 10 gives 90%/10%, 3 and 1 gives 75%/25%. The default is 1, and weight 0 means no traffic at all. Weights are not percentages; they are divided by their sum.

Filters change a request on the way through. Three you must know first (the standard set also has `ResponseHeaderModifier`, which edits headers of the answer, and `RequestMirror`, which copies requests to a second backend and ignores its replies; a rule can also carry `timeouts`):

```yaml
    filters:
    - type: RequestHeaderModifier
      requestHeaderModifier:
        add: [{name: x-env, value: staging}]
        remove: [x-debug]
    - type: RequestRedirect
      requestRedirect:
        scheme: https
        statusCode: 301
    - type: URLRewrite
      urlRewrite:
        path:
          type: ReplacePrefixMatch
          replacePrefixMatch: /
```

`RequestRedirect` answers the client itself (301 or 302), so it is used without a backend. `URLRewrite` can change `hostname` and `path`; `ReplacePrefixMatch` swaps the matched prefix, `ReplaceFullPath` replaces the whole path. Do not combine RequestRedirect with URLRewrite in one rule.

### Reading status conditions

Everything you debug is in `status`. The controller writes conditions on the Gateway, on each listener and on each route for each parent:

- **Accepted**: the object is valid and was taken by a controller. A route is not Accepted when the parent does not exist, the listener name is wrong (`NoMatchingParent`), the hostnames do not intersect (`NoMatchingListenerHostname`) or the namespace is not allowed (`NotAllowedByListeners`).
- **Programmed** (Gateway, listener): the configuration is live in the data plane. A bad port or an unresolved certificate shows here.
- **ResolvedRefs**: every reference resolved. False with `BackendNotFound` (no such Service) or `RefNotPermitted` (cross-namespace reference without a ReferenceGrant).

```bash
k get gateway edge -n infra -o jsonpath='{.status.conditions[?(@.type=="Programmed")].status}'
k get httproute shop -n infra -o jsonpath='{.status.parents[0].conditions[*].type}{"\n"}{.status.parents[0].conditions[*].status}{"\n"}'
k describe httproute shop -n infra
k get gateway edge -n infra -o jsonpath='{.status.listeners[0].attachedRoutes}'
```

Routes can attach to several Gateways, so status is a **list of parents**, each with its own conditions. `attachedRoutes` on a listener counts the routes accepted there.

### Crossing namespaces: allowedRoutes and ReferenceGrant

Two separate gates. The first decides which namespaces may **attach routes** to a listener, via `allowedRoutes.namespaces.from`: `Same` (the default, only the Gateway's own namespace), `All`, or `Selector` with a label selector on Namespace objects:

```yaml
    allowedRoutes:
      namespaces:
        from: Selector
        selector:
          matchLabels:
            gateway-access: granted
```

The second decides whether a route may **point at objects in another namespace**. A backendRef with `namespace: data` is only honoured when the target namespace holds a **ReferenceGrant** that allows it. The grant lives in the namespace of the thing being referenced:

```yaml
apiVersion: gateway.networking.k8s.io/v1beta1
kind: ReferenceGrant
metadata:
  name: allow-shop-routes
  namespace: data
spec:
  from:
  - group: gateway.networking.k8s.io
    kind: HTTPRoute
    namespace: shop
  to:
  - group: ""
    kind: Service
```

`to` may add `name` to allow one object. The same mechanism covers a Gateway listener referencing a TLS Secret in another namespace. Without the grant the route is Accepted but `ResolvedRefs` is False with `RefNotPermitted`.

### Migrating from Ingress, and the other route kinds

An Ingress converts almost mechanically: `ingressClassName` becomes the Gateway's `gatewayClassName`; `rules[].host` becomes route `hostnames`; each path becomes a match (`pathType: Prefix` becomes `PathPrefix`, `Exact` stays `Exact`); the backend `service.name` and `port.number` become a `backendRef`; the `tls` block moves to an HTTPS listener on the Gateway. Controller **annotations have no direct equivalent**: rewrites and redirects become filters, anything else needs implementation-specific features (Traefik's own annotations map to its Middleware CRDs, not to standard filters). The `ingress2gateway` tool reads existing Ingresses and prints Gateway and HTTPRoute YAML to review and apply; it is a starting point, not a finished answer. Switch traffic only after the route is Accepted, then delete the Ingress.

Also on the exam: **GRPCRoute** (standard channel) routes gRPC by service and method name with the same parentRefs and backendRefs shape. **TLSRoute** routes TLS connections by SNI hostname without parsing HTTP, for passthrough listeners; see which route kinds the cluster has with `k api-resources`.

Worked example, a route that does not work. The client gets 404 for `shop.example.test`. Read the status first (the reason is `NoMatchingListenerHostname`, so the route hostname is outside the listener's `*.example.test`):

```bash
k get httproute shop -n infra -o jsonpath='{.status.parents[0].conditions[?(@.type=="Accepted")].reason}'   # NoMatchingListenerHostname
k get gateway edge -n infra -o jsonpath='{.spec.listeners[*].hostname}'   # compare with the route hostnames
k patch httproute shop -n infra --type=merge -p '{"spec":{"hostnames":["shop.example.test"]}}'
k exec client -- wget -qO- -T 3 --header 'Host: shop.example.test' http://traefik.traefik.svc/cart
```

The reason string tells you which gate failed, so you change one field, not three.

### Exam traps

- A Gateway listener on a port the controller does not serve is not Programmed. In this lab only 8000 works for HTTP; on the exam use the port the task states, and read the Programmed message when it is False.
- Route hostnames that do not intersect the listener hostname: Accepted False. A route without hostnames inherits the listener's.
- `allowedRoutes` defaults to `Same`. A route from another namespace is silently refused until you set `All` or a selector and label the namespace.
- `backendRefs.port` is the Service port. A cross-namespace backend needs a ReferenceGrant in the target namespace, naming the route's namespace under `from`.
- Weights are ratios, not percentages, and weight 0 sends nothing.
- `sectionName` must match a listener `name` exactly.
- Test with a Host header: `wget --header 'Host: ...'`. A 404 means no route matched; a 503 usually means no ready endpoints behind the backend.
- Read `status.parents[*].conditions` before touching anything.

### Do it fast

```bash
k get gatewayclass,gateway,httproute -A
k explain httproute.spec.rules.backendRefs
k explain gateway.spec.listeners.allowedRoutes
k describe httproute NAME -n NS
k get gateway NAME -n NS -o jsonpath='{.status.conditions[*].type}'
```

There is no imperative `create` for Gateway or HTTPRoute: copy a manifest from the docs (search "Gateway API" and "HTTP routing" on kubernetes.io, or the HTTPRoute guide) and edit names, hostnames and backends. Apply with `k apply -f`, then wait with `k wait --for=condition=Programmed gateway/NAME -n NS --timeout=60s`. For Ingress migration, search "ingress2gateway".
