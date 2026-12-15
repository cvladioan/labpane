# items/c07-mixed.yaml lab18
fresh_ns mx-route
k -n mx-route create deployment docs --image=nginx:1.27-alpine
k -n mx-route expose deployment docs --port=80
wait_rollout mx-route deploy/docs
k -n mx-route apply -f - <<'EOF2'
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: edge
spec:
  gatewayClassName: traefik
  listeners:
  - name: web
    protocol: HTTP
    port: 8000
EOF2
k -n mx-route wait --for=condition=Programmed gateway/edge --timeout=60s
