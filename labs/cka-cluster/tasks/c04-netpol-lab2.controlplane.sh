# items/c04-netpol.yaml lab2
fresh_ns np-fe
k -n np-fe run api --image=nginx:1.27-alpine --port=80 -l app=api
k -n np-fe expose pod api --port=80
k -n np-fe run fe --image=busybox:1.37 -l role=frontend -- sleep 3600
k -n np-fe run other --image=busybox:1.37 -l role=other -- sleep 3600
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
  namespace: np-fe
spec:
  podSelector: {}
  policyTypes: [Ingress]
EOF
wait_pod np-fe api
wait_pod np-fe fe
wait_pod np-fe other
