# incidents/c02-autoscaling.yaml k-autoscale-target-too-high
fresh_ns as-orders
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders-api
  namespace: as-orders
spec:
  replicas: 2
  selector:
    matchLabels:
      app: orders-api
  template:
    metadata:
      labels:
        app: orders-api
    spec:
      containers:
      - name: spin
        image: busybox:1.37
        command: ["sh", "-c", "while true; do :; done"]
        resources:
          requests:
            cpu: 50m
          limits:
            cpu: 100m
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: orders-api
  namespace: as-orders
  annotations:
    ticket: t-3101
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: orders-api
  minReplicas: 2
  maxReplicas: 6
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 500
YAML
wait_rollout as-orders deploy/orders-api
