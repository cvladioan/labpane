# items/c04-netpol.yaml lab9
fresh_ns np-prod np-obs
k -n np-prod run web --image=nginx:1.27-alpine --port=80 -l app=web
k -n np-prod expose pod web --port=80
k -n np-prod run admin --image=busybox:1.37 -l role=admin -- sleep 3600
k -n np-prod run guest --image=busybox:1.37 -l role=guest -- sleep 3600
k -n np-obs run probe --image=busybox:1.37 -l app=probe -- sleep 3600
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
  namespace: np-prod
spec:
  podSelector: {}
  policyTypes: [Ingress, Egress]
EOF
wait_pod np-prod web
wait_pod np-prod admin
wait_pod np-prod guest
wait_pod np-obs probe
