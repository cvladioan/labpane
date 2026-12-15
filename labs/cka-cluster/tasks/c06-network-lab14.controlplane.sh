# items/c06-network.yaml lab14
fresh_ns nw-door
k -n nw-door create deployment site --image=nginx:1.27-alpine --replicas=2
wait_rollout nw-door deploy/site
k -n nw-door run client --image=busybox:1.37 --command -- sleep 7200
k -n nw-door apply -f - <<'EOF2'
apiVersion: v1
kind: Service
metadata:
  name: site
spec:
  selector:
    app: sites
  ports:
  - port: 80
    targetPort: 80
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: site
spec:
  ingressClassName: traefik
  rules:
  - host: site.nw.test
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: site
            port:
              number: 8080
EOF2
wait_pod nw-door client
