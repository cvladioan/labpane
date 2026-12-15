# incidents/c03-rbac.yaml k-rbac-nodes-rolebinding
fresh_ns rbac-i1
k delete clusterrolebinding rbac-i1-nodes --ignore-not-found
k create clusterrole rbac-i1-node-viewer --verb=get,list --resource=nodes --dry-run=client -o yaml | k apply -f -
k annotate clusterrole rbac-i1-node-viewer ticket=t-7001 --overwrite
k -n rbac-i1 create rolebinding lee-nodes --clusterrole=rbac-i1-node-viewer --user=rbac-i1-lee
