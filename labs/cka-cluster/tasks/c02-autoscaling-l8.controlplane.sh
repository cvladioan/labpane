# items/c02-autoscaling.yaml l8
fresh_ns hpa-typo
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shipper
  namespace: hpa-typo
spec:
  replicas: 3
  selector:
    matchLabels:
      app: shipper
  template:
    metadata:
      labels:
        app: shipper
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
  name: shipper-hpa
  namespace: hpa-typo
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: shipping
  minReplicas: 2
  maxReplicas: 7
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 50
YAML
wait_rollout hpa-typo deploy/shipper
