# items/c02-deployments.yaml l3
fresh_ns store
k -n store create deployment catalog --image=nginx:1.27-alpine --replicas=4
k -n store expose deploy catalog --port=80
wait_rollout store deploy/catalog
