# items/c02-autoscaling.yaml l3
mkdir -p /opt/answers
rm -f /opt/answers/hpa-paced.txt
fresh_ns hpa-behavior
k apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: queue
  namespace: hpa-behavior
spec:
  replicas: 2
  selector:
    matchLabels:
      app: queue
  template:
    metadata:
      labels:
        app: queue
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        resources:
          requests:
            cpu: 100m
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: courier
  namespace: hpa-behavior
spec:
  replicas: 2
  selector:
    matchLabels:
      app: courier
  template:
    metadata:
      labels:
        app: courier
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
  name: queue-hpa
  namespace: hpa-behavior
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: queue
  minReplicas: 1
  maxReplicas: 5
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 50
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: courier-hpa
  namespace: hpa-behavior
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: courier
  minReplicas: 2
  maxReplicas: 6
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 60
YAML
k -n hpa-behavior patch hpa courier-hpa --type merge -p '{"spec":{"behavior":{"scaleUp":{"stabilizationWindowSeconds":0}}}}'
wait_rollout hpa-behavior deploy/queue
wait_rollout hpa-behavior deploy/courier
