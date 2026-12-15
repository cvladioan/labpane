# incidents/c03-rbac.yaml k-rbac-token-opt-out
fresh_ns rbac-i4
k -n rbac-i4 create serviceaccount exporter
k -n rbac-i4 patch serviceaccount exporter -p '{"automountServiceAccountToken":false}'
k -n rbac-i4 create role pod-lister --verb=list --resource=pods
k -n rbac-i4 create rolebinding exporter-lists --role=pod-lister --serviceaccount=rbac-i4:exporter
k -n rbac-i4 create deployment exporter --image=nginx:1.27-alpine --replicas=2
k -n rbac-i4 set serviceaccount deployment/exporter exporter
k -n rbac-i4 annotate deployment exporter ticket=t-7004
wait_rollout rbac-i4 deploy/exporter
