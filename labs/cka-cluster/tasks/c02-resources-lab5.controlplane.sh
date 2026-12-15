# items/c02-resources.yaml lab5
fresh_ns resl5
k -n resl5 create deployment crunch --image=nginx:1.27-alpine --replicas=2
k -n resl5 set resources deploy/crunch --requests=cpu=500,memory=32Mi
wait_for 30 k -n resl5 get pods -o name
