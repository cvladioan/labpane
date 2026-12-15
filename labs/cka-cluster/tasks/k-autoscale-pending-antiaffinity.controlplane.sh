# incidents/c02-autoscaling.yaml k-autoscale-pending-antiaffinity
fresh_ns as-trade
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: trade
  namespace: as-trade
spec:
  replicas: 1
  selector:
    matchLabels:
      app: trade
  template:
    metadata:
      labels:
        app: trade
    spec:
      affinity:
        podAntiAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
          - labelSelector:
              matchLabels:
                app: trade
            topologyKey: kubernetes.io/hostname
      containers:
      - name: spin
        image: busybox:1.37
        command: ["sh", "-c", "while true; do :; done"]
        resources:
          requests:
            cpu: 25m
          limits:
            cpu: 50m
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
  minReplicas: 1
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
