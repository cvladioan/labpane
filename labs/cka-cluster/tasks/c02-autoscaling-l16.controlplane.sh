# items/c02-autoscaling.yaml l16
fresh_ns hpa-limits
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: meter
  namespace: hpa-limits
  annotations:
    ticket: hpa-lim
spec:
  replicas: 1
  selector:
    matchLabels:
      app: meter
  template:
    metadata:
      labels:
        app: meter
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        resources:
          limits:
            cpu: 200m
YAML
wait_rollout hpa-limits deploy/meter
