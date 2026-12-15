# items/c02-autoscaling.yaml l10
fresh_ns hpa-avg
k -n hpa-avg create deployment sessions --image=nginx:1.27-alpine --replicas=2
wait_rollout hpa-avg deploy/sessions
k apply -f - <<'YAML'
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: sessions-scale
  namespace: hpa-avg
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: sessions
  minReplicas: 2
  maxReplicas: 5
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 70
YAML
