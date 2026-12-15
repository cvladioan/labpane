# items/c06-network.yaml lab4
fresh_ns nw-named
k -n nw-named apply -f - <<'EOF2'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: media
spec:
  replicas: 2
  selector:
    matchLabels: {app: media}
  template:
    metadata:
      labels: {app: media}
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        ports:
        - "containerPort: 80"
---
apiVersion: v1
kind: Service
metadata:
  name: media
spec:
  selector:
    app: media
  ports:
  - port: 80
    targetPort: web
EOF2
wait_rollout nw-named deploy/media
k -n nw-named run client --image=busybox:1.37 --command -- sleep 7200
wait_pod nw-named client
