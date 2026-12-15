# items/c02-deployments.yaml l2
fresh_ns retail
k -n retail create deployment cart --image=nginx:1.27-alpine --replicas=2
wait_rollout retail deploy/cart
