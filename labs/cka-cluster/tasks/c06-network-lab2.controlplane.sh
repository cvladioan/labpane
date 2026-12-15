# items/c06-network.yaml lab2
fresh_ns nw-probe
k -n nw-probe apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: portal
spec:
  replicas: 2
  selector:
    matchLabels: {app: portal}
  template:
    metadata:
      labels: {app: portal}
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        ports:
        - "containerPort: 80"
        readinessProbe:
          httpGet:
            path: /
            port: 8081
          periodSeconds: 3
---
apiVersion: v1
kind: Service
metadata:
  name: portal
spec:
  selector:
    app: portal
  ports:
  - port: 80
    targetPort: 80
EOF2
k -n nw-probe wait pod -l app=portal --for=jsonpath='{.status.phase}'=Running --timeout=60s
k -n nw-probe run client --image=busybox:1.37 --command -- sleep 7200
wait_pod nw-probe client
