# items/c03-rbac.yaml lab2
fresh_ns rbac-l2
k delete clusterrolebinding rbacl2-node-reader --ignore-not-found
k delete clusterrole rbacl2-node-reader --ignore-not-found
rm -f /opt/answers/rbacl2-nodes.txt
k create clusterrole rbacl2-node-reader --verb=get,list --resource=nodes
k annotate clusterrole rbacl2-node-reader ticket=t-2201
k -n rbac-l2 create rolebinding rbacl2-node-reader --clusterrole=rbacl2-node-reader --user=ops-amir
