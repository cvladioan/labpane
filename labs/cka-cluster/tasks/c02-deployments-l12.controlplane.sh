# items/c02-deployments.yaml l12
fresh_ns plat
k -n plat create deployment runner --image=nginx:1.27-alpine --replicas=1
wait_rollout plat deploy/runner
