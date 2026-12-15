# items/c02-resources.yaml lab4
fresh_ns resl4
k -n resl4 create deployment batch --image=nginx:1.27-alpine --replicas=2
wait_rollout resl4 deploy/batch
