# items/c02-autoscaling.yaml l4
fresh_ns hpa-norequest
k -n hpa-norequest create deployment tally --image=nginx:1.27-alpine --replicas=2
wait_rollout hpa-norequest deploy/tally
k apply -f - <<'YAML'
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: tally
  namespace: hpa-norequest
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: tally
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
k -n hpa-norequest annotate hpa tally ticket=hpa-4
