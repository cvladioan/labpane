# items/c03-rbac.yaml lab14
fresh_ns rbac-l14a rbac-l14b rbac-l14c
k delete clusterrole rbacl14-cm-editor --ignore-not-found
k -n rbac-l14a create serviceaccount syncer
