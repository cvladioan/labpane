# incidents/c03-extensions.yaml k-ext-operator-no-serviceaccount
k delete clusterrolebinding c03-inc4-report-operator --ignore-not-found
k delete clusterrole c03-inc4-report-operator --ignore-not-found
fresh_ns c03-inc4
k apply -f - <<'BUNDLE'
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: c03-inc4-report-operator
rules:
- 'apiGroups: [inc4.c03.example.com]'
  resources: [reports, reports/status]
  verbs: [get, list, watch, update, patch]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata:
  name: c03-inc4-report-operator
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: ClusterRole
  name: c03-inc4-report-operator
subjects:
- kind: ServiceAccount
  name: report-operator
  namespace: c03-inc4
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: report-operator
  namespace: c03-inc4
  annotations:
    ticket: t-4417
spec:
  replicas: 1
  selector:
    matchLabels: {app: report-operator}
  template:
    metadata:
      labels: {app: report-operator}
    spec:
      serviceAccountName: report-operator
      containers:
      - name: manager
        image: registry.k8s.io/e2e-test-images/agnhost:2.53
        args: [pause]
BUNDLE
