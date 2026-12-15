# items/c04-services.yaml lab18
rm -f /opt/answers/svc-l18-ready.txt
fresh_ns svc-l18
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
  namespace: svc-l18
spec:
  replicas: 2
  selector:
    matchLabels:
      app: orders
      tier: back
  template:
    metadata:
      labels:
        app: orders
        tier: back
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
        ports:
        - name: http
          containerPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: orders
  namespace: svc-l18
  annotations:
    ticket: t-1818
spec:
  selector:
    app: orders
    tier: front
  ports:
  - port: 80
    targetPort: htp
YAML
k -n svc-l18 run client --image=busybox:1.37 --command -- sleep 3600
wait_rollout svc-l18 deploy/orders
wait_pod svc-l18 client
