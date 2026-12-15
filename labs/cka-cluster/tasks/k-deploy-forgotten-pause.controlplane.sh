# incidents/c02-deployments.yaml k-deploy-forgotten-pause
fresh_ns fin
k -n fin create deployment ledger --image=nginx:1.27-alpine --replicas=3
wait_rollout fin deploy/ledger
k -n fin annotate deploy/ledger labpane/original=yes
k -n fin rollout pause deploy/ledger
k -n fin set image deploy/ledger nginx=nginx:1.28-alpine
