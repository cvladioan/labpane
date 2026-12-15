# incidents/c02-autoscaling.yaml k-autoscale-quota-ceiling
fresh_ns as-trade
k apply -f - <<'YAML'
apiVersion: v1
kind: ResourceQuota
metadata:
  name: trade-pods
  namespace: as-trade
spec:
  hard:
    pods: "3"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: trade
  namespace: as-trade
spec:
  replicas: 2
  selector:
    matchLabels:
      app: trade
  template:
    metadata:
      labels:
        app: trade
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
  name: trade
  namespace: as-trade
  annotations:
    ticket: t-3519
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: trade
  minReplicas: 2
  maxReplicas: 6
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 50
YAML
wait_rollout as-trade deploy/trade
