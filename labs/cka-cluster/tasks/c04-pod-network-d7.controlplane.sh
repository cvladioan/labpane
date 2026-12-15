# items/c04-pod-network.yaml d7
mkdir -p /opt/answers
rm -f /opt/answers/c04-targetport.txt
fresh_ns net-tp net-tp-client
k -n net-tp apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: billing
  annotations:
    ticket: t-7650
spec:
  replicas: 2
  selector:
    matchLabels:
      app: billing
  template:
    metadata:
      labels:
        app: billing
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
---
apiVersion: v1
kind: Service
metadata:
  name: billing
spec:
  selector:
    app: billing
  ports:
  - port: 80
    targetPort: 8080
EOF
k -n net-tp-client run caller --image=busybox:1.37 -- sleep 3600
wait_rollout net-tp deploy/billing
k -n net-tp-client wait --for=condition=Ready pod/caller --timeout=90s
