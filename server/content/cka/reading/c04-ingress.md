### What Ingress is and what it needs

A Service gives Pods a stable address inside the cluster. To let HTTP and HTTPS traffic in from outside, and to share one entry point between many applications, you use an **Ingress**: an API object that holds routing rules such as "requests for host `shop.example.com` and path `/api` go to Service `api` port 80".

An Ingress object does nothing by itself. It is only a declaration. Something has to read it and act on it, and that something is an **Ingress controller**: a program running in the cluster (ingress-nginx, Traefik, HAProxy, a cloud load balancer integration ...) that watches Ingress objects and configures a reverse proxy to match. Kubernetes ships no controller. If none is installed, `kubectl apply` of an Ingress succeeds and nothing ever happens. That is the first thing to check when "the Ingress is ignored".

In the lab cluster the controller is Traefik, running in namespace `traefik` behind a Service named `traefik` (a NodePort Service, ports 80 and 443). Inside the cluster you reach it at `traefik.traefik.svc`. The controller routes by the HTTP `Host` header and path, so a test request just has to carry the right `Host`.

Ingress handles HTTP and HTTPS only (layer 7). For raw TCP or UDP you use a Service of type NodePort or LoadBalancer. The `networking.k8s.io/v1` Ingress API is stable but frozen: new features go into the Gateway API (a later module), which is the designated successor.

```text
browser --Host: shop.example.com--> Traefik (NodePort 80)
                                      |  reads Ingress rules (host + path)
                                      v
                       Service api:80 --> EndpointSlice --> Pod IPs
```

### IngressClass: picking the controller

A cluster can run several controllers. The **IngressClass** object names one of them. It is cluster-scoped and has a `spec.controller` string that identifies the implementation (for Traefik that is `traefik.io/ingress-controller`). An Ingress chooses its controller with `spec.ingressClassName`, which must equal the name of an IngressClass.

```bash
k get ingressclass
```

```text
NAME      CONTROLLER                      PARAMETERS   AGE
traefik   traefik.io/ingress-controller   <none>       3d
```

Two names are in play and people mix them up: the class **name** (what you write in the Ingress) and the controller string (what the controller looks for). Only the name goes into your manifest.

One IngressClass can be marked as the default with the annotation `ingressclass.kubernetes.io/is-default-class: "true"`. Ingresses created without `ingressClassName` then get that class filled in by admission. If there is no default, a classless Ingress has no guaranteed owner: whether a controller picks it up depends on that controller's configuration, so do not count on it. If more than one class is marked default, the API server refuses new Ingresses that omit the class. In the lab cluster the `traefik` class is **not** the default, so always set the class explicitly. An Ingress whose class names an IngressClass that does not exist is owned by nobody.

The old way, the annotation `kubernetes.io/ingress.class`, is deprecated. Use the field. Controllers may still honour the annotation, but exam answers should use `spec.ingressClassName`.

### Rules: host, path and pathType

Each rule has an optional `host` and a list of `paths`. A rule without a host matches every host. A host may be an exact name or a wildcard such as `*.example.com`, which matches exactly one extra label (`a.example.com` yes, `a.b.example.com` no).

Every path needs a `pathType`; the API rejects the object without it.

| pathType | Behaviour |
| --- | --- |
| `Exact` | Matches only that exact path, case-sensitive. `/status` does not match `/status/`. |
| `Prefix` | Matches by path elements split on `/`. `/api` matches `/api`, `/api/` and `/api/v2`, but not `/apis`. |
| `ImplementationSpecific` | The controller decides. Often it behaves like Prefix, but do not rely on it. |

When several paths match, the longest match wins, and `Exact` beats `Prefix`. The path is passed through unchanged: a request for `/api/v2` reaches the backend as `/api/v2`. Stripping or rewriting the prefix needs a controller-specific feature (an annotation, or a Traefik middleware), not plain Ingress.

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: shop
  namespace: web
spec:
  ingressClassName: traefik
  rules:
  - host: shop.example.com
    http:
      paths:
      - path: /api
        pathType: Prefix
        backend:
          service:
            name: api
            port:
              number: 80
      - path: /
        pathType: Prefix
        backend:
          service:
            name: frontend
            port:
              name: http
```

### Backends and the default backend

A backend names a Service **in the same namespace as the Ingress** (an Ingress cannot point to a Service in another namespace) and a port, either `port.number` or `port.name`, never both. The port is the **Service port**, not the container's `targetPort`. If the Service exposes `80 -> 8080`, the Ingress says 80. Using the number of the container port is a classic cause of a 503 or 404 that looks like a controller problem.

The controller sends traffic to the Pods behind the Service, normally to the Endpoints directly. A Service with no ready endpoints therefore means the Ingress has nothing to route to. Check the EndpointSlices (`k get endpointslices -l kubernetes.io/service-name=SVC`) before suspecting the Ingress; the older `k get endpoints` still works but prints a deprecation warning.

`spec.defaultBackend` is the fallback for requests that match no rule. An Ingress with a defaultBackend and no rules sends everything to one Service. If an Ingress has no `defaultBackend`, unmatched requests are handled by the controller's own default (typically a 404 page). A backend can also be a `resource` (a reference to another object type such as a storage bucket), which only specialised controllers understand.

### Building and testing an Ingress fast

Generate it. `kubectl create ingress` writes the whole object from a rule string:

```bash
k create ingress shop -n web --class=traefik \
  --rule="shop.example.com/api*=api:80" \
  --rule="shop.example.com/*=frontend:80,tls=shop-tls"
```

The rule format is `host/path=service:port`, optionally followed by `,tls` or `,tls=SECRET`. Quote the rule: the shell would otherwise try to expand the `*` as a file glob. The star matters: a path **ending in `*`** becomes `Prefix`, a path without it becomes `Exact`. Repeat `--rule` for more rules, and add `--default-backend=svc:port`, `--annotation key=value` and `--dry-run=client -o yaml` as needed.

In the exam there is usually no `traefik.traefik.svc` name. You are given a node address and the controller's node port instead, and the same idea applies: `curl -H 'Host: shop.example.com' http://NODE_IP:NODE_PORT/api/ping`. Find the port with `k get svc -n traefik` and the node IP with `k get nodes -o wide`.

To test in the lab, run a throwaway client Pod and send a request with the Host header:

```bash
k run tmp --rm -it --image=busybox:1.37 --restart=Never -- \
  wget -qO- -T 3 --header 'Host: shop.example.com' http://traefik.traefik.svc/api/ping
```

`k get ingress` shows CLASS, HOSTS, ADDRESS and PORTS; `k describe ingress NAME` lists each rule with its backend Service and the Pod IPs currently behind it. A backend shown as `<error: services "x" not found>` or with an empty endpoint list tells you where to look. The ADDRESS column is filled by the controller and may stay empty with a NodePort setup; that is not a fault.

Worked example: `/api` must reach Service `api` (port 80, targetPort 8080) in namespace `web`. The Ingress backend says `port.number: 80`. The check is `wget --header 'Host: shop.example.com' http://traefik.traefik.svc/api/ping` from a Pod: a 404 means no rule or class matched, a 503 usually means the rule matched but the Service has no ready endpoints or the wrong port.

### TLS on an Ingress

The controller terminates TLS. You give it a certificate and key stored in a Secret of type `kubernetes.io/tls` (keys `tls.crt` and `tls.key`) in the **same namespace** as the Ingress, and reference it under `spec.tls`:

```bash
k create secret tls shop-tls -n web --cert=tls.crt --key=tls.key
```

```yaml
spec:
  ingressClassName: traefik
  tls:
  - hosts:
    - shop.example.com
    secretName: shop-tls
  rules:
  - host: shop.example.com
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: frontend
            port:
              number: 80
```

`spec.tls` is a list, so one Ingress can serve several hosts with different certificates: each entry has its own `hosts` and `secretName`, and the controller picks the certificate whose entry matches the host the client asks for. The `hosts` in each entry should be covered by its certificate. If `secretName` is empty, the controller serves its default certificate. A Secret created as `Opaque` with the right keys is not accepted by every controller, and the `type` of a Secret cannot be changed: delete it and create it again as a TLS secret. After the controller, traffic to the Pods is plain HTTP unless you configure otherwise. `k get ingress` shows ports `80, 443` once a tls section exists.

### Annotations, ingress-nginx and the Gateway API

Behaviour beyond host/path routing (rewrites, timeouts, redirects, body size, authentication) is configured with **annotations** whose names belong to one controller. An `nginx.ingress.kubernetes.io/...` annotation means nothing to Traefik, and a Traefik annotation means nothing to nginx. Switching controllers means re-doing every annotation, which is the main weakness of Ingress.

Two worked examples for Traefik, the controller of this lab. The annotation `traefik.ingress.kubernetes.io/router.entrypoints: web` limits an Ingress to the plain-HTTP entry point (`websecure` is the TLS one). Plain Ingress cannot strip a path prefix, so where nginx would use its `rewrite-target` annotation, Traefik uses a `Middleware` object in the Ingress's namespace and a reference to it from an annotation. The reference has the form `<namespace>-<middleware>@kubernetescrd`.

```yaml
apiVersion: traefik.io/v1alpha1
kind: Middleware
metadata:
  name: strip-api
  namespace: web
spec:
  stripPrefix:
    prefixes:
    - /api
```

```bash
k annotate ingress shop -n web traefik.ingress.kubernetes.io/router.middlewares=web-strip-api@kubernetescrd
```

With that in place a request for `/api/ping` reaches the backend as `/ping`. On the exam the docs of the controller in use give the exact syntax, so search them instead of relying on memory.

The ingress-nginx project, once the most common controller, was retired in March 2026: no more releases or security fixes. Clusters that still run it should migrate, and exam material that assumes it is only context. The Gateway API (GatewayClass, Gateway, HTTPRoute) is the successor: it is role-oriented, supports header and weight routing in the standard fields, and does not depend on annotations. You will meet it in the next module. Ingress remains on the exam and in huge numbers of clusters.

### Exam traps

- No controller or wrong class: the Ingress exists and nothing serves it. Check `k get ingressclass` and `spec.ingressClassName` first.
- `kubectl create ingress` without a trailing `*` makes an `Exact` path, so `/app/page` returns 404. Quote the whole `--rule` value so the shell does not glob the `*`.
- The backend port must be the Service `port`, not the `targetPort`; the Service must be in the Ingress's namespace.
- A Service with no endpoints (selector mismatch, Pods not ready) looks exactly like an Ingress bug.
- `pathType` is mandatory in `networking.k8s.io/v1`; `ImplementationSpecific` is not portable.
- TLS Secret in the wrong namespace, or of type `Opaque`, or not matching the host.
- Annotations are controller-specific; do not carry them between controllers.
- Test with the correct `Host` header, otherwise a host-based rule never matches.

### Do it fast

```bash
k get ingressclass
k create ingress NAME -n NS --class=CLASS --rule="HOST/PATH*=SVC:PORT[,tls=SECRET]"
k create ingress NAME -n NS --class=CLASS --default-backend=SVC:PORT --dry-run=client -o yaml
k create secret tls SECRET -n NS --cert=tls.crt --key=tls.key
k get ingress -n NS
k describe ingress NAME -n NS
k get endpointslices -n NS -l kubernetes.io/service-name=SVC
k explain ingress.spec.rules.http.paths
```

In the exam browser, search for "Ingress" in the Kubernetes docs concepts section and use `k explain` for field names. The `kubectl create ingress` examples are on the kubectl reference page for `create ingress`.
