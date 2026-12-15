# items/c02-autoscaling.yaml l11
fresh_ns hpa-freeze
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: stream
  namespace: hpa-freeze
spec:
  replicas: 3
  selector:
    matchLabels:
      app: stream
  template:
    metadata:
      labels:
        app: stream
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: 100m
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: stream
  namespace: hpa-freeze
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: stream
  minReplicas: 3
  maxReplicas: 12
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 70
YAML
wait_rollout hpa-freeze deploy/stream
