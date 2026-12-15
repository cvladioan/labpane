# items/c04-netpol.yaml lab6
k label ns kube-system name- >/dev/null 2>&1 || true
fresh_ns np-dns
k -n np-dns run web --image=nginx:1.27-alpine --port=80 -l app=web
k -n np-dns expose pod web --port=80
k -n np-dns run client --image=busybox:1.37 -l role=client -- sleep 3600
wait_pod np-dns web
wait_pod np-dns client
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-egress
  namespace: np-dns
spec:
  podSelector: {}
  policyTypes: [Egress]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: client-egress
  namespace: np-dns
spec:
  podSelector:
    matchLabels:
      role: client
  policyTypes: [Egress]
  egress:
  - to:
    - namespaceSelector:
        matchLabels:
          name: kube-system
      podSelector:
        matchLabels:
          k8s-app: kube-dns
    ports:
    - protocol: UDP
      port: 53
    - protocol: TCP
      port: 53
  - to:
    - podSelector:
        matchLabels:
          app: web
    ports:
    - protocol: TCP
      port: 80
EOF
