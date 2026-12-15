# items/c02-scheduling.yaml lab15
fresh_ns sch-lab15
k -n sch-lab15 create deployment edge --image=nginx:1.27-alpine --replicas=2
wait_rollout sch-lab15 deploy/edge
