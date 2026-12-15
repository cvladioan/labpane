# items/c03-rbac.yaml lab13
fresh_ns rbac-l13
k delete clusterrolebinding rbac-l13-interns-admin --ignore-not-found
k create clusterrolebinding rbac-l13-interns-admin --clusterrole=cluster-admin --group=rbac-l13-interns
