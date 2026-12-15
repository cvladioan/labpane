# items/c06-network.yaml lab13
rm -f /opt/answers/nw-gw-port.txt
fresh_ns nw-gw
k -n nw-gw create deployment shop-web --image=nginx:1.27-alpine
k -n nw-gw expose deployment shop-web --port=8080 --target-port=80
wait_rollout nw-gw deploy/shop-web
k -n nw-gw apply -f - <<'EOF2'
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
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: shopfront
spec:
  parentRefs:
  - name: edge
  hostnames:
  - shop.gw.test
  rules:
  - backendRefs:
    - name: shopweb
      port: 80
EOF2
