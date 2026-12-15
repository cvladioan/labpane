# items/c04-pod-network.yaml d10
fresh_ns net-cfg
k -n net-cfg apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: portal
spec:
  replicas: 2
  selector:
    matchLabels:
      app: portal
  template:
    metadata:
      labels:
        app: portal
    spec:
      containers:
      - name: portal
        image: nginx:1.27-alpine
---
apiVersion: v1
kind: Service
metadata:
  name: portal
  annotations:
    ticket: t-7688
spec:
  selector:
    app: portal
  ports:
  - port: 80
    targetPort: 8081
YAML
k -n net-cfg run portal-probe --image=busybox:1.37 -- sleep 3600
wait_rollout net-cfg deploy/portal
k -n net-cfg wait --for=condition=Ready pod/portal-probe --timeout=90s
