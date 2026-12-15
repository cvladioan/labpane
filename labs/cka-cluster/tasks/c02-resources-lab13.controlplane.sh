# items/c02-resources.yaml lab13
fresh_ns resl13
k -n resl13 create quota qb --hard=requests.cpu=1,requests.memory=1Gi
k -n resl13 create deployment site --image=nginx:1.27-alpine --replicas=2
wait_for 30 k -n resl13 get rs -o name
