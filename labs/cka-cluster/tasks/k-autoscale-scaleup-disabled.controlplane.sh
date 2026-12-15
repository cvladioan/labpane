# incidents/c02-autoscaling.yaml k-autoscale-scaleup-disabled
fresh_ns as-feed
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: feed
  namespace: as-feed
spec:
  replicas: 2
  selector:
    matchLabels:
      app: feed
  template:
    metadata:
      labels:
        app: feed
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
  name: feed
  namespace: as-feed
  annotations:
    ticket: t-3402
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: feed
  minReplicas: 2
  maxReplicas: 6
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 50
  behavior:
    scaleUp:
      selectPolicy: Disabled
    scaleDown:
      stabilizationWindowSeconds: 600
YAML
wait_rollout as-feed deploy/feed
