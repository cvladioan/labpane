# items/c02-autoscaling.yaml l12
fresh_ns hpa-pin
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: batchui
  namespace: hpa-pin
  annotations:
    ticket: pin-1
spec:
  replicas: 1
  selector:
    matchLabels:
      app: batchui
  template:
    metadata:
      labels:
        app: batchui
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: 100m
YAML
wait_rollout hpa-pin deploy/batchui
k apply -f - <<'YAML'
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: batchui
  namespace: hpa-pin
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: batchui
  minReplicas: 1
  maxReplicas: 4
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 60
YAML
