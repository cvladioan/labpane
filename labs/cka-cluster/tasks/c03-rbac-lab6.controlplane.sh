# items/c03-rbac.yaml lab6
fresh_ns rbac-l6
k -n rbac-l6 create serviceaccount flagger
k -n rbac-l6 create configmap feature-flags --from-literal=beta=off
k -n rbac-l6 create configmap other-config --from-literal=mode=plain
k -n rbac-l6 create secret generic flag-signing-key --from-literal=key=abc123
k -n rbac-l6 create secret generic unrelated --from-literal=x=y
k -n rbac-l6 create deployment flag-sync --image=nginx:1.27-alpine
wait_rollout rbac-l6 deploy/flag-sync
