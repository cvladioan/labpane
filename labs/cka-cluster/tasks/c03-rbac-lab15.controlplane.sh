# items/c03-rbac.yaml lab15
fresh_ns rbac-l15
k -n rbac-l15 create serviceaccount reporter
k -n rbac-l15 create serviceaccount janitor
