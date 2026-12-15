# incidents/c02-autoscaling.yaml k-autoscale-max-ceiling
fresh_ns as-crunch
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: crunch
  namespace: as-crunch
spec:
  replicas: 2
  selector:
    matchLabels:
      app: crunch
  template:
    metadata:
      labels:
        app: crunch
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
  name: crunch
  namespace: as-crunch
  annotations:
    ticket: t-3207
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: crunch
  minReplicas: 2
  maxReplicas: 2
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 50
YAML
wait_rollout as-crunch deploy/crunch
