# items/c07-mixed.yaml lab14
fresh_ns mx-np
k -n mx-np run db --image=nginx:1.27-alpine --port=80 -l app=db
k -n mx-np expose pod db --port=80
k -n mx-np run api --image=busybox:1.37 -l app=api -- sleep 3600
k -n mx-np run other --image=busybox:1.37 -l app=other -- sleep 3600
wait_pod mx-np db
wait_pod mx-np api
wait_pod mx-np other
k apply -f - <<'EOF2'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-in
  namespace: mx-np
spec:
  podSelector: {}
  policyTypes: [Ingress]
EOF2
