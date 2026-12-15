# incidents/c02-resources.yaml k-res-quota-leftover-hog
fresh_ns res-inc-quota
k -n res-inc-quota create quota team-budget --hard=requests.cpu=1,requests.memory=1Gi
k -n res-inc-quota create deployment loadtest-old --image=nginx:1.27-alpine --replicas=4
k -n res-inc-quota set resources deploy/loadtest-old --requests=cpu=200m,memory=100Mi
wait_rollout res-inc-quota deploy/loadtest-old
k -n res-inc-quota create deployment checkout --image=nginx:1.27-alpine --replicas=2
k -n res-inc-quota set resources deploy/checkout --requests=cpu=200m,memory=100Mi
k -n res-inc-quota annotate deploy/checkout ticket=t-9013
wait_for 30 k -n res-inc-quota get rs -o name
