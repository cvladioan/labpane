# items/c02-resources.yaml lab1
fresh_ns resl1
k -n resl1 create deployment api --image=nginx:1.27-alpine --replicas=2
wait_rollout resl1 deploy/api
