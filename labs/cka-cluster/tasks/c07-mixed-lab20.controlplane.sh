# items/c07-mixed.yaml lab20
fresh_ns mx-hpa
k -n mx-hpa apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 2
  selector:
    matchLabels: {app: web}
  template:
    metadata:
      labels: {app: web}
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: 50m
EOF2
wait_rollout mx-hpa deploy/web
