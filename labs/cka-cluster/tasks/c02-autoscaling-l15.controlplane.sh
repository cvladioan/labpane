# items/c02-autoscaling.yaml l15
fresh_ns hpa-load
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: hpa-load
spec:
  replicas: 1
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: 10m
          limits:
            cpu: 100m
---
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: hpa-load
spec:
  selector:
    app: web
  ports:
  - port: 80
YAML
wait_rollout hpa-load deploy/web
