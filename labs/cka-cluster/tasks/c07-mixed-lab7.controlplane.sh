# items/c07-mixed.yaml lab7
fresh_ns mx-roll
k -n mx-roll create deployment checkout --image=nginx:1.27-alpine --replicas=2
wait_rollout mx-roll deploy/checkout
k -n mx-roll set image deploy/checkout nginx=nginx:1.99-alpine
