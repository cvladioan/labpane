# items/c02-autoscaling.yaml l10
fresh_ns hpa-avg
k -n hpa-avg create deployment sessions --image=nginx:1.27-alpine --replicas=2
wait_rollout hpa-avg deploy/sessions
