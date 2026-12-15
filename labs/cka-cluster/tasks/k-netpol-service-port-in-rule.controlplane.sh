# incidents/c04-netpol.yaml k-netpol-service-port-in-rule
fresh_ns np-orders
k -n np-orders run orders --image=nginx:1.27-alpine --port=80 -l app=orders
k -n np-orders run web --image=busybox:1.37 -l role=web -- sleep 3600
k -n np-orders run stranger --image=busybox:1.37 -l role=stranger -- sleep 3600
k apply -f - <<'EOF'
apiVersion: v1
kind: Service
metadata:
  name: orders
  namespace: np-orders
spec:
  selector:
    app: orders
  ports:
  - port: 8080
    targetPort: 80
EOF
wait_pod np-orders orders
wait_pod np-orders web
wait_pod np-orders stranger
k apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: orders-in
  namespace: np-orders
spec:
  podSelector:
    matchLabels:
      app: orders
  policyTypes: [Ingress]
  ingress:
  - from:
    - podSelector:
        matchLabels:
          role: web
    ports:
    - protocol: TCP
      port: 8080
EOF
