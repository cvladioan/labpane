# incidents/c03-rbac.yaml k-rbac-aggregate-labels
k delete clusterrolebinding rbac-i5-oncall --ignore-not-found
k delete clusterrole rbac-i5-oncall rbac-i5-oncall-pods rbac-i5-oncall-nodes rbac-i5-oncall-events --ignore-not-found
cat <<'EOF' | k apply -f -
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: rbac-i5-oncall
aggregationRule:
  clusterRoleSelectors:
  - matchLabels:
      rbac.labpane.io/aggregate-to-i5-oncall: "true"
rules: []
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: rbac-i5-oncall-pods
  labels:
    rbac.labpane.io/aggregate-to-i5-oncall: "true"
rules:
- apiGroups: [""]
  resources: ["pods"]
  verbs: ["get", "list", "watch"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: rbac-i5-oncall-nodes
  labels:
    rbac.labpane.io/aggregate-to-i5-on-call: "true"
rules:
- apiGroups: [""]
  resources: ["nodes"]
  verbs: ["get", "list", "watch"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: rbac-i5-oncall-events
  labels:
    rbac.labpane.io/aggregate-to-i5-oncall: "yes"
rules:
- apiGroups: [""]
  resources: ["events"]
  verbs: ["get", "list", "watch"]
EOF
k create clusterrolebinding rbac-i5-oncall --clusterrole=rbac-i5-oncall --group=rbac-i5-oncall
