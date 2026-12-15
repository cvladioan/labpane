### Walk the path, do not guess

A request from one Pod to a Service crosses six layers, and a fault in any of them looks like "it does not work". The exam rewards the engineer who checks the layers in a fixed order and stops at the first broken one:

1. **Pod Ready**: are there Pods, and are they Running and Ready?
2. **Endpoints**: does the Service list their IPs?
3. **Service ports**: do `port` and `targetPort` fit the container?
4. **DNS**: does the name resolve to the ClusterIP?
5. **NetworkPolicy**: is a policy dropping the packets?
6. **kube-proxy and CNI**: are the node-level rules and the Pod network healthy?

The failure message already narrows the field. From a busybox Pod, `wget: bad address 'web'` is DNS. `wget: download timed out` means packets vanish silently, which is a NetworkPolicy, a dead endpoint or a broken node network. `Connection refused` means something answered with a reset: either the Service has no endpoints at all (kube-proxy rejects the connection) or a Pod got the packet but nothing listens on that port. An HTTP error such as 404 or 502 means you reached an application, so the network is fine.

**Worked example.** A ticket says `http://web` fails from the Pod `client` in `shop`. Walk it:

```text
k -n shop get pods --show-labels            web-5d-x  1/1 Running   app=web          layer 1 ok
k -n shop get endpointslices -l kubernetes.io/service-name=web
                                            ENDPOINTS 10.244.1.7                     layer 2 ok
k -n shop describe svc web | grep -E 'Port|Endpoints'
                                            Port: 80/TCP  TargetPort: 8080/TCP       layer 3: suspect
k -n shop exec client -- wget -qO- -T 3 http://web
                                            wget: can't connect: Connection refused  a listener is missing
```

An endpoint exists but the refusal says nothing listens on 8080. The container serves on 80, so `kubectl patch svc web -n shop -p '{"spec":{"ports":[{"port":80,"targetPort":80}]}}'` fixes it. Layers 4 to 6 were never touched.

Work from the cheap, API-only checks (layers 1 to 3) towards the expensive ones. Most exam tasks are solved before DNS even comes up.

### Pod Ready, then endpoints

A Service sends traffic only to Pods that match its `spec.selector` **and** are Ready. The control plane records that set in EndpointSlice objects, one or more per Service, labelled `kubernetes.io/service-name`. The old Endpoints object still exists, but it is deprecated and prints a warning on read, so use slices.

```bash
kubectl get pods -n shop --show-labels
kubectl get svc web -n shop -o jsonpath='{.spec.selector}'
kubectl get endpointslices -n shop -l kubernetes.io/service-name=web
kubectl describe svc web -n shop
```

`describe svc` prints `Selector:`, `Port:`, `TargetPort:` and an `Endpoints:` line. `<none>` there is the classic "Service with no endpoints" ticket. Two causes cover nearly all of them:

- **Selector does not match.** A typo in the key or the value, a label that was renamed in the Deployment template, or a selector aimed at the wrong label set. Compare `--show-labels` with the selector letter by letter. The selector must match the **Pod** labels, not the Deployment's own labels.
- **Pods exist but are not Ready.** Look at the READY column. `0/1` with status `Running` almost always means a failing readiness probe: `describe pod` shows `Readiness probe failed: ...` events, and the Pod IP stays out of the endpoints until the probe passes. A readiness failure never restarts the container (that is liveness). Pods in `ImagePullBackOff` or `Pending` never become Ready either, so the endpoint list is empty for a different reason.

Fix the probe or the label at its source when the task allows it: the Deployment template, so the repair survives the next rollout. When the task says to keep the Pods as they are, or the Deployment's own selector is immutable, change the Service instead: `kubectl set selector` or a patch repairs a wrong Service selector and the endpoints update within seconds. The task text decides which object you may touch.

### Service ports and targetPort

A Service port has a `port` (what clients use), a `targetPort` (what the Pod receives) and optionally a `name`. If `targetPort` is omitted it equals `port`. `targetPort` can be a number or the **name** of a container port.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: shop
spec:
  selector:
    app: web
  ports:
  - name: http
    port: 80
    targetPort: http      # a container port named "http"
```

With a named `targetPort`, every selected Pod must declare `ports: - name: http, containerPort: N`. A Pod without that name is simply left out of the endpoints, so a name mismatch looks exactly like a selector mismatch: empty endpoint list, healthy Pods. A wrong **number** is different: the endpoints exist, but connections end in `Connection refused` because the Pod has no listener there. Compare `kubectl get svc -o yaml` with the container's real port, which `kubectl describe pod` or the application's own config tells you.

Remember that a NetworkPolicy is evaluated against the Pod port after translation, so it must name the `targetPort` value, not the Service port.

### DNS from the Pod's point of view

Pods learn their resolver from `/etc/resolv.conf`, written by the kubelet. In a healthy cluster it holds the `kube-dns` Service IP as nameserver, a search path of `<ns>.svc.cluster.local svc.cluster.local cluster.local`, and `options ndots:5`. That is why `web` works inside the same namespace, `web.shop` works from another one, and the full name is `web.shop.svc.cluster.local`.

```bash
kubectl exec -n shop client -- cat /etc/resolv.conf
kubectl exec -n shop client -- nslookup web
kubectl get pods -n kube-system -l k8s-app=kube-dns
kubectl logs -n kube-system -l k8s-app=kube-dns
kubectl -n kube-system get cm coredns -o jsonpath='{.data.Corefile}'
```

Fault hunting, in order: does the Pod's `resolv.conf` point at the `kube-dns` ClusterIP? Is the Pod's `dnsPolicy` the default `ClusterFirst`? (`Default` inherits the node's resolver and knows no cluster names; `None` needs a `dnsConfig`.) Are the CoreDNS Pods Running and Ready (the `coredns` Deployment in `kube-system`; scaled to 0 means no DNS at all)? Does the Service `kube-dns` have endpoints? Does the Corefile still contain the `kubernetes cluster.local in-addr.arpa ip6.arpa` block? A typo in that zone makes every cluster name fail while outside names still work. After editing the `coredns` ConfigMap, restart with `kubectl -n kube-system rollout restart deploy coredns` rather than waiting for the `reload` plugin.

### NetworkPolicy, the silent culprit

Traffic that vanishes with a timeout, between Pods that are both healthy, is a policy until proven otherwise. The rules to keep in your head:

- A Pod becomes isolated for a direction as soon as **any** policy selects it with that `policyTypes` entry. Policies only add allowances; they never subtract.
- A `from` or `to` list holds items. Within one item, `namespaceSelector` and `podSelector` are combined with AND. Separate items are ORed, which usually opens far more than intended.
- Egress isolation also blocks DNS. A deny-egress policy needs a rule to port 53, UDP and TCP, towards the CoreDNS Pods in `kube-system` (select them with `namespaceSelector` on `kubernetes.io/metadata.name: kube-system` plus `podSelector` on `k8s-app: kube-dns`).
- Ports are Pod ports. Selectors are by label, so a mislabelled Pod or namespace is silently outside the rule.

```bash
kubectl get netpol -A
kubectl describe netpol db-in -n shop
kubectl get ns --show-labels
```

`describe netpol` prints which Pods the policy selects and each rule in words. Compare it with `get pods --show-labels` of both sides. The lab cluster uses kindnet, which enforces policies.

### kube-proxy and the CNI

If Pods, endpoints, ports, DNS and policies are all right, look at the node. kube-proxy runs as a DaemonSet in `kube-system`, reads its settings from the `kube-proxy` ConfigMap and programs iptables rules so that a Service IP reaches an endpoint. A missing or crashing kube-proxy Pod means new Services or endpoint changes never reach that node: old rules stay, new ones are not written.

```bash
kubectl -n kube-system get ds kube-proxy
kubectl -n kube-system logs ds/kube-proxy
kubectl -n kube-system get pods -o wide
iptables-save | grep web          # on the node, as root
```

The CNI provides Pod IPs and Pod-to-Pod routing. Typical signs of trouble: Pods stuck in `ContainerCreating` with "failed to setup network for sandbox", a node `NotReady` with "cni plugin not initialized", or Pods on different nodes unable to reach each other while same-node traffic works. Check the CNI DaemonSet (`kindnet` here), the Pod CIDRs on the nodes (`kubectl get nodes -o jsonpath='{.items[*].spec.podCIDR}'`) and the container runtime logs.

### When the front door fails

An Ingress or an HTTPRoute is only a routing rule for the controller (Traefik in the lab). When a request through it fails, read the status code first. A `404` means no rule matched: wrong host, wrong path, or the rule was attached to the wrong class or Gateway. A `502` or `503` means a rule matched but its backend is unusable: the backend Service name is misspelled, lives in another namespace, uses a port that does not exist, or has an empty EndpointSlice.

```bash
kubectl describe ingress site -n shop       # Rules, Backends, and "<error: services ... not found>"
kubectl get httproute site -n shop -o yaml  # status.parents[].conditions: Accepted, ResolvedRefs
kubectl get gateway -n shop                 # PROGRAMMED should be True
kubectl get endpointslices -n shop -l kubernetes.io/service-name=site-svc
```

On an HTTPRoute, `ResolvedRefs=False` with reason `BackendNotFound` means the `backendRefs` name or port does not match any Service. A backend reference to a Service in a different namespace is refused unless a ReferenceGrant allows it. Fix the reference, then check the backend Service itself with the same layered method as before.

### Test from inside with a debug Pod

You cannot judge cluster networking from the control-plane shell, because the node sits in a different network position than a Pod: policies, DNS settings and routing can differ. Run the test from a Pod, ideally in the namespace of the client that complains.

```bash
kubectl run tmp -n shop --image=busybox:1.37 --rm -it --restart=Never -- sh
  # inside: wget -qO- -T 3 http://web ; nslookup web ; cat /etc/resolv.conf
kubectl exec -n shop client -- wget -qO- -T 3 http://web
kubectl debug -it web-7c9-abc -n shop --image=busybox:1.37 --target=nginx
kubectl debug node/cka-worker -it --image=busybox:1.37
```

`kubectl debug POD` adds an **ephemeral container** that shares the Pod's network namespace, so `localhost` is the application. Use it for images without a shell. `--target` also joins the process namespace of that container. An ephemeral container cannot be removed afterwards. `kubectl debug node/NAME` starts a Pod on that node with the host filesystem mounted under `/host`. Always set `-T 3` on `wget`, otherwise a dropped packet hangs your terminal.

Test in layers: the Service name (`http://web`), then the ClusterIP, then one Pod IP from the slice (`kubectl get pods -o wide`). If the Pod IP works but the ClusterIP does not, suspect the Service or kube-proxy. If the name fails but the ClusterIP works, it is DNS.

### Exam traps

- A Service with healthy Pods and an empty endpoint list is a selector, a named-port or a readiness problem, never a "Service is broken" problem.
- `Running` is not `Ready`. Read the READY column.
- Changing the Service when the Deployment label is the real fault, or the reverse: decide which side the task says to keep.
- After you deleted a Pod by hand, a NetworkPolicy that matched by Pod label still applies to the new Pod. Policies follow labels, not Pod names.
- A deny-egress policy without a port 53 rule makes names fail while IPs still work.
- Testing from the control-plane node and concluding "it works". Test from a Pod.
- Port mix-ups: the policy needs the Pod port, the Service `port` is for clients, `targetPort` is for the container.
- Editing the `coredns` ConfigMap and not restarting CoreDNS, or testing before the new Pods are Ready.

### Do it fast

```bash
k get pods -n NS --show-labels
k get svc,endpointslices -n NS
k describe svc SVC -n NS | grep -E 'Selector|Port|Endpoints'
k describe pod POD -n NS | tail -20
k get events -n NS --sort-by=.lastTimestamp
k get netpol -n NS ; k describe netpol NAME -n NS
k run t -n NS --image=busybox:1.37 --rm -it --restart=Never -- wget -qO- -T 3 http://SVC
k exec -n NS CLIENT -- nslookup SVC
k -n kube-system get deploy coredns ; k -n kube-system get ds kube-proxy
k set selector svc/SVC app=web -n NS
```

Docs to search: "Debug Services" and "Debugging DNS Resolution" under Tasks, "Network Policies" under Concepts.
