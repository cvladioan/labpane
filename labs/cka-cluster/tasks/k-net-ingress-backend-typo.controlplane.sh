# incidents/c06-network.yaml k-net-ingress-backend-typo
fresh_ns net-inc5
k -n net-inc5 create deployment catalog --image=nginx:1.27-alpine
k -n net-inc5 expose deployment catalog --port=80
wait_rollout net-inc5 deploy/catalog
k -n net-inc5 run client --image=busybox:1.37 --command -- sleep 7200
k -n net-inc5 apply -f - <<'EOF2'
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: catalog
  annotations:
    ticket: t-6105
spec:
  ingressClassName: traefik
  rules:
  - host: catalog.inc.test
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: catalogue
            port:
              number: 80
EOF2
wait_pod net-inc5 client
