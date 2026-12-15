# incidents/c04-services.yaml k-svc-stale-release-label
fresh_ns svcinc-orders
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
  namespace: svcinc-orders
  annotations:
    ticket: t-4410
spec:
  replicas: 2
  selector:
    matchLabels:
      app: orders
  template:
    metadata:
      labels:
        app: orders
        release: r2
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
---
apiVersion: v1
kind: Service
metadata:
  name: orders
  namespace: svcinc-orders
spec:
  selector:
    app: orders
    release: r1
  ports:
  - port: 80
YAML
k -n svcinc-orders run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svcinc-orders deploy/orders
wait_pod svcinc-orders client
