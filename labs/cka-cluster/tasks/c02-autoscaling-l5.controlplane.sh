# items/c02-autoscaling.yaml l5
fresh_ns hpa-floor
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
  namespace: hpa-floor
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ledger
  template:
    metadata:
      labels:
        app: ledger
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: 100m
YAML
wait_rollout hpa-floor deploy/ledger
k apply -f - <<'YAML'
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: ledger
  namespace: hpa-floor
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: ledger
  minReplicas: 2
  maxReplicas: 10
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 80
YAML
k -n hpa-floor annotate hpa ledger ticket=floor-5
