# items/c02-resources.yaml lab12
fresh_ns resl12
k -n resl12 create deployment payments --image=nginx:1.27-alpine --replicas=2
k -n resl12 set resources deploy/payments --requests=cpu=100m,memory=128Mi
k -n resl12 annotate deploy/payments ticket=t-8841
wait_rollout resl12 deploy/payments
