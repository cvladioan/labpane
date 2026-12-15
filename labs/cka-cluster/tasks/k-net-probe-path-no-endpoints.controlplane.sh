# incidents/c06-network.yaml k-net-probe-path-no-endpoints
fresh_ns net-inc1
k -n net-inc1 apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: intranet
  annotations:
    ticket: t-6101
spec:
  replicas: 2
  selector:
    matchLabels: {app: intranet}
  template:
    metadata:
      labels: {app: intranet}
    spec:
      containers:
      - name: httpd
        image: httpd:2.4-alpine
        ports:
        - "containerPort: 80"
        readinessProbe:
          httpGet:
            path: /healthz
            port: 80
          periodSeconds: 3
---
apiVersion: v1
kind: Service
metadata:
  name: intranet
spec:
  selector:
    app: intranet
  ports:
  - port: 80
    targetPort: 80
EOF2
k -n net-inc1 wait pod -l app=intranet --for=jsonpath='{.status.phase}'=Running --timeout=60s
k -n net-inc1 run client --image=busybox:1.37 --command -- sleep 7200
wait_pod net-inc1 client
