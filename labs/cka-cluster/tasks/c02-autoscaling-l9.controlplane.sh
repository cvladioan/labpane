# items/c02-autoscaling.yaml l9
fresh_ns hpa-sidecar
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: portal
  namespace: hpa-sidecar
spec:
  replicas: 2
  selector:
    matchLabels:
      app: portal
  template:
    metadata:
      labels:
        app: portal
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: 100m
      - name: tail
        image: busybox:1.37
        command: ["sleep", "3600"]
YAML
wait_rollout hpa-sidecar deploy/portal
k apply -f - <<'YAML'
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: portal
  namespace: hpa-sidecar
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: portal
  minReplicas: 2
  maxReplicas: 5
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 50
YAML
k -n hpa-sidecar annotate hpa portal ticket=side-9
