# items/c03-rbac.yaml lab9
fresh_ns rbac-l9
k -n rbac-l9 create serviceaccount collector
k -n rbac-l9 create deployment collector-app --image=nginx:1.27-alpine
wait_rollout rbac-l9 deploy/collector-app
