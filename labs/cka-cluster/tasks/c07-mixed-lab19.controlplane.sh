# items/c07-mixed.yaml lab19
fresh_ns mx-drain
k -n mx-drain create deployment batch --image=nginx:1.27-alpine --replicas=2
wait_rollout mx-drain deploy/batch
