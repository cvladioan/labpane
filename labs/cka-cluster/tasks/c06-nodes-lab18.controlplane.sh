# items/c06-nodes.yaml lab18
fresh_ns nodes-audit
k delete clusterrole node-reader --ignore-not-found
k delete clusterrolebinding node-auditor-view --ignore-not-found
