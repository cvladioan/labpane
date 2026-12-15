# items/c06-network.yaml lab10
fresh_ns nw-sts
k -n nw-sts apply -f - <<'EOF2'
apiVersion: v1
kind: Service
metadata:
  name: kv
spec:
  selector:
    app: kv
  ports:
  - port: 80
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: kv
spec:
  serviceName: kv
  replicas: 2
  selector:
    matchLabels: {app: kv}
  template:
    metadata:
      labels: {app: kv}
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
EOF2
k -n nw-sts rollout status sts/kv --timeout=90s
k -n nw-sts run client --image=busybox:1.37 --command -- sleep 7200
wait_pod nw-sts client
