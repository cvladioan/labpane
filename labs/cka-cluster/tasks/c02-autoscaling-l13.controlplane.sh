# items/c02-autoscaling.yaml l13
rm -f /opt/answers/metrics-service.txt /opt/answers/metrics-available.txt
fresh_ns hpa-probe
k -n hpa-probe create deployment probe --image=nginx:1.27-alpine --replicas=1
k -n hpa-probe set resources deploy probe --requests=cpu=50m
wait_rollout hpa-probe deploy/probe
