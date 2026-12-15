# items/c03-rbac.yaml lab4
fresh_ns rbac-l4
cat <<'EOF' | k apply -f -
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: deploy-viewer
  namespace: rbac-l4
  annotations:
    ticket: t-4410
rules:
- apiGroups: [""]
  resources: ["deployments"]
  verbs: ["get", "list"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: lena-views
  namespace: rbac-l4
subjects:
- kind: User
  name: dev-lena
  apiGroup: rbac.authorization.k8s.io
roleRef:
  kind: Role
  name: deploy-viewer
  apiGroup: rbac.authorization.k8s.io
EOF
