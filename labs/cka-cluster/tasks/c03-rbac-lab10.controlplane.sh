# items/c03-rbac.yaml lab10
fresh_ns rbac-l10
k -n rbac-l10 create serviceaccount batch-bot
k -n rbac-l10 create deployment batch-worker --image=nginx:1.27-alpine --replicas=2
k -n rbac-l10 set serviceaccount deployment/batch-worker batch-bot
wait_rollout rbac-l10 deploy/batch-worker
