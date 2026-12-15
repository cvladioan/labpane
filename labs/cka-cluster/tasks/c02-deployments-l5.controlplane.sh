# items/c02-deployments.yaml l5
fresh_ns crm
k -n crm create deployment contacts --image=nginx:1.27-alpine --replicas=2
wait_rollout crm deploy/contacts
k -n crm set image deploy/contacts nginx=nginx:1.28-alpine
wait_rollout crm deploy/contacts
k -n crm set env deploy/contacts TRACE=on
wait_rollout crm deploy/contacts
