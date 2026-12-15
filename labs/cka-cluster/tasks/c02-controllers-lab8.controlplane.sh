# items/c02-controllers.yaml lab8
fresh_ns ctl-lab8
k -n ctl-lab8 create deployment cart --image=nginx:1.27-alpine --replicas=3
wait_rollout ctl-lab8 deploy/cart
