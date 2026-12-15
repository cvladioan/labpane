### What a Service gives you

Pods come and go, and every new Pod gets a new IP. A **Service** is the stable front door in front of a changing set of Pods: one virtual IP (the ClusterIP), one DNS name, and a rule that says which Pods stand behind it. Clients talk to the Service; the cluster picks a backend.

There is no process behind a ClusterIP and no network interface that owns it. On every node, **kube-proxy** watches Services and EndpointSlices and programs the node's packet rules (iptables in this cluster), so a packet sent to the ClusterIP is rewritten to the address of one ready Pod. kube-proxy can also run in an nftables mode (generally available since v1.33); `k -n kube-system get cm kube-proxy -o yaml` shows which `mode` the cluster uses. The consequences you will meet on the exam: the ClusterIP is only reachable from inside the cluster network, it does not answer `ping` (only the declared ports work), and it is allocated from the Service CIDR (here `10.96.0.0/16`), which is a different range from the Pod CIDR.

```text
client Pod --> shop.store:80 (DNS) --> ClusterIP 10.96.12.7:80
                                           |  kube-proxy rules on the client's node
                                           v
                    EndpointSlice: 10.244.1.5:8080, 10.244.2.9:8080 (ready Pods only)
```

A Service only knows about Pods through **labels**. Its `spec.selector` is a plain map of key and value pairs, all of which must match a Pod's labels, in the Service's own namespace. A Service is not tied to a Deployment: anything that carries the right labels is a backend.

### Ports and selectors

Three port fields cause most of the trouble, so learn them as a chain: client, Service, Pod.

- `port`: the port the Service listens on, on its ClusterIP. Clients use this.
- `targetPort`: the port on the Pod that traffic is forwarded to. It defaults to the same number as `port`. It can be a number or the **name** of a container port.
- `nodePort`: only for NodePort and LoadBalancer Services, the port opened on every node.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: shop
  namespace: store
spec:
  selector:
    app: shop
    tier: front
  ports:
  - name: http
    port: 80
    targetPort: web
  - name: metrics
    port: 9100
    targetPort: 9100
```

The container side of the name:

```yaml
containers:
- name: app
  image: nginx:1.27-alpine
  ports:
  - name: web
    containerPort: 80
```

With a named `targetPort`, each Pod can map the name to a different number, which lets you change the container port without touching the Service. If a Pod has no port with that name, that Pod simply gets no endpoint. When a Service has more than one port, every port needs a `name`. `containerPort` in the Pod spec is documentation for Kubernetes (the container listens on whatever it listens on), so a wrong `targetPort` is not caught by anything: it just gives "connection refused".

Worked example: Deployment `web` (label `app=web`) listens on 8080 and clients should dial port 80. `k expose deployment web --port=80 --target-port=8080` creates a Service with selector `app=web`, `port: 80` and `targetPort: 8080`. Dialing `web:80` reaches a Pod on 8080; dialing `web:8080` gets nothing, because the Service never listened on 8080.

### The Service types

| Type | What you get |
|---|---|
| `ClusterIP` (default) | A virtual IP reachable inside the cluster |
| `NodePort` | A ClusterIP plus the same port opened on every node, from 30000 to 32767 |
| `LoadBalancer` | A NodePort plus a request to a cloud controller for an external IP |
| `ExternalName` | A DNS alias (CNAME) to an outside name; no proxying, no ClusterIP, no selector |
| Headless (`clusterIP: None`) | No virtual IP: DNS returns the Pod IPs directly |

Each type builds on the one before it. A NodePort Service is also a ClusterIP Service. A **LoadBalancer** Service is a NodePort Service with an extra step, and in this cluster nothing performs that step: `EXTERNAL-IP` stays `<pending>` forever, but the ClusterIP and the node port work normally. `<pending>` is therefore not an error to fix; it means no cloud load balancer controller is installed.

An **ExternalName** Service has no selector and no endpoints; the cluster DNS answers a lookup of the Service name with a CNAME to `spec.externalName`. Use it to give an outside host an in-cluster name. A **headless** Service (set `clusterIP: None` at creation, it cannot be changed later) skips the virtual IP: the DNS name resolves to the IPs of the ready Pods, which is what StatefulSets and peer discovery want.

Pick the `nodePort` yourself only when the task says so; otherwise it is allocated. A value outside the API server's range is rejected.

### Endpoints and EndpointSlices

The selector is turned into a list of Pod addresses by a controller. That list is what kube-proxy really reads, so it is the first thing to look at when a Service does not work.

The modern object is the **EndpointSlice** (`discovery.k8s.io/v1`). Each slice carries up to 100 endpoints, is labelled `kubernetes.io/service-name=<service>`, and records per endpoint the addresses, the Pod it targets and the conditions `ready`, `serving` and `terminating`. The older **Endpoints** object (same name as the Service) is deprecated since v1.33: it still exists, `kubectl get ep` still works and prints a deprecation warning, but you should read EndpointSlices.

```bash
k -n store get svc shop
k -n store get endpoints shop
k -n store get endpointslices -l kubernetes.io/service-name=shop
k -n store describe svc shop
```

In `describe svc`, the `Endpoints:` line is your answer. Empty (`<none>`) means no ready Pod matches. A Service with no endpoints refuses connections quickly instead of hanging. Only Pods that are **Ready** are listed as ready endpoints: a failing readiness probe keeps a Pod out (the old Endpoints object shows it under `notReadyAddresses`, a slice shows `ready: false`), and a Pod being deleted becomes `terminating`.

Worked example of a broken Service: the clients get "connection refused" and `describe` shows this.

```text
Selector:   app=shop
Port:       http  80/TCP
TargetPort: 80/TCP
Endpoints:  <none>
```

`k get pods --show-labels` shows the Pods carry `app=shopfront`. Either `k set selector svc shop app=shopfront` or relabel the Pods; the endpoint list fills within a second, and nothing else needed changing.

### Readiness, affinity and traffic policies

Readiness gates traffic. A new Pod receives requests only after its readiness probe passes, and a Pod that starts failing it is removed from the endpoints without being restarted. A Service that has Pods "Running 0/1" has no endpoints, and the fix is the probe or the app, not the Service. Setting `publishNotReadyAddresses: true` publishes the addresses regardless, which is used for peer discovery.

Five more fields change how the Service routes:

- `sessionAffinity: ClientIP` sends one client IP to the same Pod. The default is `None`. The window is `sessionAffinityConfig.clientIP.timeoutSeconds` (default 10800).
- `externalTrafficPolicy: Local` (NodePort and LoadBalancer only) sends external traffic only to Pods on the node that received it and keeps the client source IP. A node without a local Pod drops the traffic. The default, `Cluster`, may forward to another node and hide the client address.
- `internalTrafficPolicy: Local` does the same for traffic from Pods inside the cluster: only endpoints on the client's own node are used. With none, the connection fails.
- `trafficDistribution: PreferClose` asks for endpoints in the client's own zone to be preferred, with a fallback to the others when there are none. Unlike the two `Local` policies it never drops traffic.
- `ipFamilyPolicy` and `ipFamilies` choose single or dual stack; leave them alone unless asked.

### Services without a selector

If you omit `spec.selector`, no controller creates endpoints. You supply them: an EndpointSlice labelled with the Service name pointing at addresses of your choice, such as a database outside the cluster.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: legacy-db
spec:
  ports:
  - port: 5432
---
apiVersion: discovery.k8s.io/v1
kind: EndpointSlice
metadata:
  name: legacy-db-1
  labels:
    kubernetes.io/service-name: legacy-db
addressType: IPv4
ports:
- protocol: TCP
  port: 5432
endpoints:
- addresses:
  - 192.168.50.20
```

The link between the two is the label, not the name, and its value must be exactly the Service name. If the Service gives a port a `name`, the slice port must carry the same `name`, because the ports of a slice are matched to the ports of the Service by name. Addresses must not be loopback or link-local.

### Finding and testing a Service

Inside the cluster a Service is found by DNS: `shop` from the same namespace, `shop.store` from another one, and the full name `shop.store.svc.cluster.local`. (How the DNS server works is a later module.) Containers also get `SHOP_SERVICE_HOST` style variables, but only for Services that existed when the Pod started.

Test from a client Pod, because your shell is outside the Pod network:

```bash
k run client --image=busybox:1.37 --command -- sleep 3600
k exec client -- wget -qO- -T 3 http://shop.store
k exec client -- nslookup shop.store
k port-forward svc/shop 8080:80      # quick look from the control plane
```

A good order for "the Service does not work": does `describe svc` show endpoints? If not, compare `spec.selector` with `k get pods --show-labels` in the same namespace and check that the Pods are Ready. If it does, compare `targetPort` with the port the container really listens on. Then check the namespace in the name you use. Selecting the right objects is more often the bug than anything exotic.

Worked example: "make `legacy-db` resolve to 192.168.50.20 on port 5432" is the manifest pair above. After applying both, `k get endpointslices -l kubernetes.io/service-name=legacy-db` must list the address, and a client Pod can resolve `legacy-db`. If the list is empty, the label value or the Service namespace is wrong.

### Exam traps

- A Service selects Pods by label, not by Deployment name. A typo in one label value gives an empty endpoint list and no error.
- `port` is not `targetPort`. The first is what clients dial, the second is where the container listens.
- Pods that are Running but not Ready are not endpoints. Look at `READY`, then the probe.
- `<pending>` on a LoadBalancer is expected here. Do not delete the Service to "fix" it.
- A named `targetPort` must equal the container port name exactly.
- `kubectl create service clusterip` always selects `app=<name>`. If your Pods use other labels, change the selector.
- `clusterIP` cannot be changed after creation; recreate the Service for headless.
- Endpoints and slices cannot be fixed by editing: a selector Service owns them. Fix the Service or the Pods.
- NodePort numbers must be inside 30000-32767 unless the API server range was changed.
- A Service in another namespace needs the `name.namespace` form from a Pod.

### Do it fast

```bash
k expose deployment web --port=80 --target-port=8080 --name=web-svc          # ClusterIP
k expose deployment web --port=80 --type=NodePort --name=web-np
k create service nodeport web-np --tcp=80:8080 --node-port=30080
k create service clusterip db --clusterip=None --tcp=5432
k create service externalname ext --external-name=db.example.com
k set selector svc web-svc app=web
k get svc,endpoints,endpointslices -o wide
k get pods --show-labels
k get svc web-svc -o jsonpath='{.spec.selector}'
```

Remember that `expose` copies the Deployment's selector and `create service` does not. Docs to search: "Service", "EndpointSlices", "Connecting Applications with Service".
