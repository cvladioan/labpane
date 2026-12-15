# incidents/c04-coredns.yaml k-dns-corefile-parse-error
fresh_ns dns-inc-parse
k -n dns-inc-parse run probe --image=busybox:1.37 -- sleep 3600
wait_pod dns-inc-parse probe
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
        hosts {
           192.0.2.70 intranet.example.internal
           fallthrough
        }
        kubernetes cluster.local in-addr.arpa ip6.arpa {
           pods insecure
           fallthrough in-addr.arpa ip6.arpa
           ttl 30
        }
        prometheus :9153
        forwardd . /etc/resolv.conf {
           max_concurrent 1000
        }
        cache 30
        loop
        reload
        loadbalance
    }
EOF
kubectl -n kube-system rollout restart deploy coredns
sleep 15
