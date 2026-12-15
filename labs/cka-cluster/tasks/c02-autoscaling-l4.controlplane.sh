# items/c02-autoscaling.yaml l4
fresh_ns hpa-norequest
k -n hpa-norequest create deployment tally --image=nginx:1.27-alpine --replicas=2
wait_rollout hpa-norequest deploy/tally
k -n hpa-norequest autoscale deployment tally --min=2 --max=5 --cpu-percent=50
k -n hpa-norequest annotate hpa tally ticket=hpa-4
