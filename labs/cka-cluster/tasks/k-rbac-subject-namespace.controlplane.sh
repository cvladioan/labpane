# incidents/c03-rbac.yaml k-rbac-subject-namespace
fresh_ns rbac-i2
k -n rbac-i2 create serviceaccount sync
k -n rbac-i2 create role cm-reader --verb=list --resource=configmaps
k -n rbac-i2 create rolebinding sync-reads --role=cm-reader --serviceaccount=default:sync
k -n rbac-i2 create deployment sync-agent --image=nginx:1.27-alpine
k -n rbac-i2 set serviceaccount deployment/sync-agent sync
k -n rbac-i2 annotate deployment sync-agent ticket=t-7002
wait_rollout rbac-i2 deploy/sync-agent
