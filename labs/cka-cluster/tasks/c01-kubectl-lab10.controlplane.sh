# items/c01-kubectl.yaml lab10
fresh_ns kctl-edit
k -n kctl-edit create deployment shop --image=nginx:1.27-alpine --replicas=2
wait_rollout kctl-edit deploy/shop
