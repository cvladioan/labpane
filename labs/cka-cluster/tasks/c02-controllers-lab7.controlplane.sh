# items/c02-controllers.yaml lab7
fresh_ns ctl-lab7
k -n ctl-lab7 create deployment api --image=nginx:1.27-alpine --replicas=2
wait_rollout ctl-lab7 deploy/api
