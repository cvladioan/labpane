# items/c04-netpol.yaml lab10
fresh_ns np-db
k -n np-db run db --image=nginx:1.27-alpine --port=80 -l app=db
k -n np-db expose pod db --port=80
k -n np-db run api --image=busybox:1.37 -l role=api -- sleep 3600
k -n np-db run stranger --image=busybox:1.37 -l role=stranger -- sleep 3600
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: db-lock
  namespace: np-db
  annotations:
    ticket: t-8010
spec:
  podSelector:
    matchLabels:
      app: database
  policyTypes: [Ingress]
  ingress:
  - from:
    - podSelector:
        matchLabels:
          role: api
EOF
wait_pod np-db db
wait_pod np-db api
wait_pod np-db stranger
