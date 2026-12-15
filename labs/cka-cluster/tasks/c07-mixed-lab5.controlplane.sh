# items/c07-mixed.yaml lab5
fresh_ns mx-sched
k label node cka-worker labpane/disk- 2>/dev/null || true
k apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: render
  namespace: mx-sched
spec:
  replicas: 2
  selector:
    matchLabels: {app: render}
  template:
    metadata:
      labels: {app: render}
    spec:
      nodeSelector:
        labpane/disk: nvme
      containers:
      - name: nginx
        image: nginx:1.27-alpine
EOF2
