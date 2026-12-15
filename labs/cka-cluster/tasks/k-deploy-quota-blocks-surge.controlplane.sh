# incidents/c02-deployments.yaml k-deploy-quota-blocks-surge
fresh_ns ops
k -n ops create quota pod-cap --hard=pods=3
k -n ops create deployment orders --image=nginx:1.27-alpine --replicas=3
wait_rollout ops deploy/orders
k -n ops set image deploy/orders nginx=nginx:1.28-alpine
wait_for 30 k -n ops get rs -o name
