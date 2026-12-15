# items/c03-rbac.yaml lab12
k delete clusterrolebinding rbacl12-monitor --ignore-not-found
k delete clusterrole rbacl12-monitor rbacl12-part-pods rbacl12-part-nodes --ignore-not-found
cat <<'EOF' | k apply -f -
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: rbacl12-part-pods
  labels:
    rbac.labpane.io/aggregate-to-l12-monitor: "true"
rules:
- apiGroups: [""]
  resources: ["pods"]
  verbs: ["get", "list", "watch"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: rbacl12-part-nodes
  labels:
    rbac.labpane.io/aggregate-to-l12-monitor: "true"
rules:
- apiGroups: [""]
  resources: ["nodes"]
  verbs: ["get", "list"]
EOF
