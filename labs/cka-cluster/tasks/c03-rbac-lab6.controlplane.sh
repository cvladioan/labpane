# items/c03-rbac.yaml lab6
fresh_ns rbac-l6
k -n rbac-l6 create serviceaccount flagger
k -n rbac-l6 create configmap feature-flags --from-literal=beta=off
k -n rbac-l6 create configmap other-config --from-literal=mode=plain
