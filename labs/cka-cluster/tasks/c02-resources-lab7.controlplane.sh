# items/c02-resources.yaml lab7
fresh_ns resl7
k -n resl7 create quota needs --hard=requests.cpu=1,requests.memory=1Gi
k -n resl7 create deployment site --image=nginx:1.27-alpine --replicas=2
wait_for 30 k -n resl7 get rs -o name
