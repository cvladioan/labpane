# items/c02-deployments.yaml l9
fresh_ns ship
k -n ship create deployment dispatch --image=nginx:1.27-alpine --replicas=2
wait_rollout ship deploy/dispatch
