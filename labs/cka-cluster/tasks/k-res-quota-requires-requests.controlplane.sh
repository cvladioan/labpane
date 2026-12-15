# incidents/c02-resources.yaml k-res-quota-requires-requests
fresh_ns res-inc-req
k -n res-inc-req create quota ns-budget --hard=requests.cpu=2,requests.memory=2Gi
k -n res-inc-req create deployment notify --image=nginx:1.27-alpine --replicas=2
k -n res-inc-req annotate deploy/notify ticket=t-3302
wait_for 30 k -n res-inc-req get rs -o name
