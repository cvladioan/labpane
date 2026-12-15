# items/c02-resources.yaml lab6
fresh_ns resl6
k -n resl6 create quota cap --hard=pods=2
k -n resl6 create deployment web --image=nginx:1.27-alpine --replicas=4
wait_for 30 k -n resl6 get rs -o name
