### Names instead of IPs

Pods and Service IPs change; names do not. Inside a cluster every Service gets a DNS name, and the program that answers those queries is **CoreDNS**. It runs as an ordinary Deployment called `coredns` in `kube-system` (two replicas by default), reached through a Service that is still named `kube-dns` for historical reasons. In this cluster that Service has the ClusterIP `10.96.0.10`, the tenth address of the Service CIDR `10.96.0.0/16`, and the cluster domain is `cluster.local`.

```
Pod (resolv.conf: nameserver 10.96.0.10) --> Service kube-dns --> CoreDNS Pods
   cluster.local names  -> answered from the API (Services, EndpointSlices)
   anything else        -> forwarded to the node's upstream resolver
```

The wiring is done by the kubelet, not by CoreDNS. When a Pod starts with the default policy, the kubelet writes `/etc/resolv.conf` into it: the `nameserver` is the kube-dns ClusterIP (the kubelet knows it from `clusterDNS` in `/var/lib/kubelet/config.yaml`), plus a search list and an `ndots` option. From then on every lookup in the container goes to CoreDNS. CoreDNS watches the API for Services, EndpointSlices and Pods and answers from that live data; everything outside the cluster domain is forwarded to the upstream resolver it inherited from the node.

### Which names exist

A Service `shop` in namespace `store` is reachable as `shop.store.svc.cluster.local`. The pattern is `<service>.<namespace>.svc.<cluster-domain>`.

| Object | DNS name | Answer |
|---|---|---|
| ClusterIP Service | `shop.store.svc.cluster.local` | A record: the ClusterIP |
| Headless Service (`clusterIP: None`) | same name | A records: one per ready Pod IP |
| ExternalName Service | same name | CNAME to `spec.externalName` |
| Pod | `10-244-1-7.store.pod.cluster.local` | A record: the Pod IP, dots turned into dashes |
| StatefulSet Pod | `db-0.db-hl.store.svc.cluster.local` | A record: that one Pod, through its headless Service `db-hl` |
| Named Service port | `_http._tcp.shop.store.svc.cluster.local` | SRV record: port number and target name |

Three details matter. The Pod A record exists only because the Corefile has `pods insecure`, which is the kubeadm default; it answers for any dashed IP without checking that such a Pod exists. A StatefulSet Pod gets its own stable name only when a **headless** Service exists whose name equals the StatefulSet's `spec.serviceName` (the Pod's `subdomain` field), and the Pod must be ready. And an SRV record needs the Service port to have a **name**: `_<port-name>._<protocol>.<service>.<namespace>.svc.<domain>`. An unnamed port produces no SRV record at all.

### Search domains and ndots

A Pod normally uses short names, which works because of the search list in its `resolv.conf`:

```
search store.svc.cluster.local svc.cluster.local cluster.local
nameserver 10.96.0.10
options ndots:5
```

The kubelet also appends the node's own search domains after these three. The resolver rule: a name with **fewer dots than ndots** is first tried with each search suffix appended, in order, and only then as typed. So in namespace `store`, `shop` becomes `shop.store.svc.cluster.local`, which exists. `shop.billing` (one dot) is tried as `shop.billing.store.svc.cluster.local` (no such name), then as `shop.billing.svc.cluster.local`, which is the Service `shop` in namespace `billing`. That is how you reach another namespace with `service.namespace`. A bare `shop` never reaches another namespace.

The price of `ndots:5` is noise: an external name such as `api.example.com` (two dots) is tried against all three suffixes before the real lookup, so each external lookup costs several extra queries that answer NXDOMAIN. Writing the name with a **trailing dot** (`api.example.com.`) makes it absolute and skips the search list. Lowering `ndots` through `dnsConfig` is the other remedy.

### CoreDNS and its Corefile

CoreDNS is a chain of plugins, configured by the `Corefile` stored under the key `Corefile` in ConfigMap `coredns` in `kube-system` and mounted into the Pods at `/etc/coredns`. This is the shape kubeadm creates:

```
.:53 {
    errors
    health {
       lameduck 5s
    }
    ready
    kubernetes cluster.local in-addr.arpa ip6.arpa {
       pods insecure
       fallthrough in-addr.arpa ip6.arpa
       ttl 30
    }
    prometheus :9153
    forward . /etc/resolv.conf
    cache 30
    loop
    reload
    loadbalance
}
```

`.:53` is a **server block**: zone `.` (everything) on port 53. The plugins: `errors` logs failures; `health` serves `/health` on 8080, used by the liveness probe; `ready` serves `/ready` on 8181, used by the readiness probe; `kubernetes` answers the cluster domain and the reverse zones from the API; `prometheus` exports metrics on 9153; `forward` sends everything else to the upstream (here the resolvers listed in the Pod's own `/etc/resolv.conf`, inherited from the node); `cache` keeps answers for up to 30 seconds; `loop` stops CoreDNS if a forwarding loop is detected; `reload` re-reads the Corefile when it changes; `loadbalance` rotates the order of A records. The order of lines in a block does not matter: CoreDNS has a fixed internal plugin order.

### Changing the Corefile

Edit the ConfigMap, then make sure the new config is live. The `reload` plugin notices a changed Corefile on its own, usually within 30 to 60 seconds, but on the exam do not wait and wonder: restart the Pods.

```bash
k -n kube-system edit cm coredns
k -n kube-system rollout restart deploy coredns
k -n kube-system rollout status deploy coredns
```

Common edits, all inside the existing `.:53` block unless stated:

```
hosts {
   192.0.2.50 legacy-db.example.internal
   fallthrough
}
rewrite name old-api.example.internal api.prod.svc.cluster.local
```

`hosts` serves fixed addresses. Without `fallthrough` it answers every query itself and the `kubernetes` plugin never gets a turn, so Service names stop resolving. `rewrite name` changes the queried name before the other plugins see it. A **stub zone** is a second server block that sends one domain to a different resolver:

```
corp.example:53 {
    errors
    cache 30
    forward . 10.96.40.7
}
```

Worked example: make `legacy-db.example.internal` resolve to 192.0.2.50 for every Pod. Add the `hosts` block above inside `.:53`, restart, and prove both halves still work:

```bash
k -n kube-system rollout restart deploy coredns && k -n kube-system rollout status deploy coredns
k exec dnscheck -- nslookup legacy-db.example.internal            # the new record
k exec dnscheck -- nslookup kubernetes.default.svc.cluster.local  # still fine: fallthrough did its job
```

A syntax error in the Corefile makes new CoreDNS Pods crash (`Unknown directive` or a parse error in `kubectl logs`); running Pods keep the old config. So after every edit, check that the rollout finished and `kubectl logs -n kube-system -l k8s-app=kube-dns` shows no errors. Also remember that `loop` halts CoreDNS when the node's resolver points back at the Pod itself (typically 127.0.0.53); the fix is to forward to real upstream addresses.

### Pod DNS policy and dnsConfig

`spec.dnsPolicy` decides how the kubelet builds the Pod's `resolv.conf`:

| Policy | Result |
|---|---|
| `ClusterFirst` (the default) | Cluster DNS first; names outside the cluster domain go to the node's upstream |
| `Default` | Inherit the node's `resolv.conf`; cluster names do **not** resolve |
| `ClusterFirstWithHostNet` | Like ClusterFirst, for Pods with `hostNetwork: true` |
| `None` | Ignore everything; use only `dnsConfig` |

Despite its name, `Default` is not the default. A `hostNetwork: true` Pod with plain `ClusterFirst` quietly behaves like `Default`, which is why it cannot resolve Services until you set `ClusterFirstWithHostNet`.

`spec.dnsConfig` adds to the generated file, or builds the whole file with policy `None` (which requires at least one nameserver, at most three are allowed):

```yaml
spec:
  dnsPolicy: ClusterFirst
  dnsConfig:
    searches: ["corp.internal"]
    options:
    - name: ndots
      value: "2"
```

These fields cannot be changed on a running Pod, so for a bare Pod you delete and recreate it; for a Deployment you patch the template.

### Debugging DNS from inside a Pod

Work from the symptom inwards. Start a throwaway client, because a real application image may not have any tools.

```bash
k run dnscheck --image=busybox:1.37 -- sleep 3600
k exec dnscheck -- cat /etc/resolv.conf
k exec dnscheck -- nslookup kubernetes.default.svc.cluster.local
k exec dnscheck -- nslookup shop.store.svc.cluster.local 10.96.0.10
```

Read the result: `NXDOMAIN` means the server answered and the name does not exist (typo, wrong namespace, Service missing, wrong cluster domain); a timeout or `connection refused` means the server is unreachable (kube-dns has no ready endpoints, a NetworkPolicy blocks UDP/TCP 53, a bad nameserver in `resolv.conf`); `SERVFAIL` means CoreDNS itself failed. Then check the server side: `k -n kube-system get pods -l k8s-app=kube-dns`, `k -n kube-system get endpointslices -l kubernetes.io/service-name=kube-dns`, `k -n kube-system logs -l k8s-app=kube-dns`, and the Corefile. If the Pod's `resolv.conf` has the wrong nameserver, look at the Pod's `dnsPolicy`/`dnsConfig` and at `clusterDNS` in the kubelet config of that node; existing Pods keep their old file, so recreate them after fixing the kubelet. Two things you may meet on other clusters: a `nameserver 169.254.20.10` in `resolv.conf` means NodeLocal DNSCache runs on the node as a local cache in front of CoreDNS (the lab has none), and a minimal application image may lack `nslookup` or `dig`, in which case `cat /etc/resolv.conf` through `kubectl exec` still works and a busybox client covers the rest.

### Exam traps

- `shop.billing` works, `shop` alone does not, across namespaces. The Pod's own namespace is searched first.
- `nslookup` of a short name is only as good as the Pod's search list; use the full name when you want to prove the record exists.
- Editing the ConfigMap is not the same as having the change live: restart the Deployment or wait for `reload`.
- A `hosts` block without `fallthrough` breaks all other names. A stub zone needs its own server block, not a line in `.:53`.
- No SRV record without a port name; no per-Pod StatefulSet name without a headless Service matching `serviceName`.
- `hostNetwork: true` needs `dnsPolicy: ClusterFirstWithHostNet`. `dnsPolicy: Default` is the node's resolver, not the cluster's.
- A default-deny egress NetworkPolicy blocks DNS (UDP and TCP 53 to kube-system) along with everything else.
- dnsPolicy and dnsConfig are immutable on a Pod; recreate it.

### Do it fast

```bash
k -n kube-system get cm coredns -o yaml
k -n kube-system rollout restart deploy coredns && k -n kube-system rollout status deploy coredns
k run dnscheck --image=busybox:1.37 -- sleep 3600
k exec dnscheck -- nslookup <svc>.<ns>.svc.cluster.local
k exec dnscheck -- nslookup -type=SRV _http._tcp.<svc>.<ns>.svc.cluster.local
k exec dnscheck -- cat /etc/resolv.conf
k -n kube-system logs -l k8s-app=kube-dns
```

Search the docs for "DNS for Services and Pods" (names, policies, dnsConfig), "Customizing DNS Service" (Corefile edits, stub domains) and "Debugging DNS Resolution".
