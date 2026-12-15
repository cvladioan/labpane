# items/c06-nodes.yaml lab8
fresh_ns shop
k -n shop create deployment cart --image=nginx:1.27-alpine --replicas=2
wait_rollout shop deploy/cart
k cordon cka-worker
k -n shop scale deploy cart --replicas=4
