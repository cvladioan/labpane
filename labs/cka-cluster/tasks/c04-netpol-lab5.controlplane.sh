# items/c04-netpol.yaml lab5
fresh_ns np-egr
k -n np-egr run web --image=nginx:1.27-alpine --port=80 -l app=web
k -n np-egr expose pod web --port=80
k -n np-egr run other --image=nginx:1.27-alpine --port=80 -l app=other
k -n np-egr expose pod other --port=80
k -n np-egr run client --image=busybox:1.37 -l role=client -- sleep 3600
wait_pod np-egr web
wait_pod np-egr other
wait_pod np-egr client
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-egress
  namespace: np-egr
spec:
  podSelector: {}
  policyTypes: [Egress]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-ingress
  namespace: np-egr
spec:
  podSelector: {}
  policyTypes: [Ingress]
EOF
