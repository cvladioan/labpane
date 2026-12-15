# items/c02-autoscaling.yaml l18
fresh_ns hpa-ops
k -n hpa-ops create deployment worker --image=nginx:1.27-alpine --replicas=2
k -n hpa-ops set resources deploy worker --requests=cpu=50m
k -n hpa-ops create serviceaccount capacity-bot
wait_rollout hpa-ops deploy/worker
