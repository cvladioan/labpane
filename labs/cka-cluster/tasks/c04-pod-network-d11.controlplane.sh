# items/c04-pod-network.yaml d11
fresh_ns net-ladder
k -n net-ladder apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 2
  selector:
    matchLabels:
      app: api
  template:
    metadata:
      labels:
        app: api
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
        readinessProbe:
          httpGet:
            path: /healthz
            port: 80
          periodSeconds: 2
---
apiVersion: v1
kind: Service
metadata:
  name: api
  annotations:
    ticket: t-7790
spec:
  selector:
    app: api
  ports:
  - port: 80
---
apiVersion: batch/v1
kind: Job
metadata:
  name: smoke
spec:
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      containers:
      - name: c
        image: busybox:1.37
        command: ["wget", "-qO-", "-T", "3", "http://api"]
EOF
wait_for 60 k -n net-ladder wait --for=condition=Failed job/smoke --timeout=5s
