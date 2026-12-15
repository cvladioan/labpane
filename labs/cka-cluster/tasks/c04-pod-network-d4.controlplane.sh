# items/c04-pod-network.yaml d4
fresh_ns net-meter
k -n net-meter apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: meter
  annotations:
    ticket: t-7633
spec:
  replicas: 2
  selector:
    matchLabels:
      app: meter
  template:
    metadata:
      labels:
        app: meter
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
---
apiVersion: v1
kind: Service
metadata:
  name: meter
  annotations:
    ticket: t-7633
spec:
  selector:
    app: meters
  ports:
  - port: 80
    targetPort: 80
EOF
k -n net-meter run meter-probe --image=busybox:1.37 -- sleep 3600
wait_rollout net-meter deploy/meter
k -n net-meter wait --for=condition=Ready pod/meter-probe --timeout=90s
