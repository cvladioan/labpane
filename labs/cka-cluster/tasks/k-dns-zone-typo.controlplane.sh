# incidents/c04-coredns.yaml k-dns-zone-typo
fresh_ns dns-inc-domain
k -n dns-inc-domain create deployment web --image=nginx:1.27-alpine
k apply -f - <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: dns-inc-domain
spec:
  clusterIP: 10.96.121.10
  selector:
    app: web
  ports:
  - port: 80
EOF
k -n dns-inc-domain run portal --image=busybox:1.37 -- sleep 3600
k -n dns-inc-domain annotate pod portal ticket=t-8101
wait_rollout dns-inc-domain deploy/web
wait_pod dns-inc-domain portal
kubectl apply -f - <<'EOF'
apiVersion: v1
kind: ConfigMap
metadata:
  name: coredns
  namespace: kube-system
data:
  Corefile: |
    .:53 {
        errors
        health {
           lameduck 5s
        }
        ready
        kubernetes cluster.locl in-addr.arpa ip6.arpa {
           pods insecure
           fallthrough in-addr.arpa ip6.arpa
           ttl 30
        }
        prometheus :9153
        forward . /etc/resolv.conf {
           max_concurrent 1000
        }
        cache 30
        loop
        reload
        loadbalance
    }
EOF
kubectl -n kube-system rollout restart deploy coredns
kubectl -n kube-system rollout status deploy coredns --timeout=120s
