# items/c02-deployments.yaml l7
fresh_ns docs
k -n docs create deployment wiki --image=nginx:1.27-alpine --replicas=2
wait_rollout docs deploy/wiki
