# items/c03-extensions.yaml lab8
k delete clusterrolebinding c03-lab8-cache-operator --ignore-not-found
k delete clusterrole c03-lab8-cache-operator --ignore-not-found
k delete crd caches.lab8.c03.example.com --ignore-not-found
fresh_ns c03-lab8-op c03-lab8-apps
mkdir -p /root/lab8
cat > /root/lab8/operator.yaml <<'BUNDLE'
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: caches.lab8.c03.example.com
spec:
  group: lab8.c03.example.com
  scope: Namespaced
  names: {plural: caches, singular: cache, kind: Cache}
  versions:
  - name: v1
    served: true
    storage: true
    subresources:
      status: {}
    schema:
      openAPIV3Schema:
        type: object
        properties:
          spec:
            type: object
            properties:
              replicas: {type: integer}
              image: {type: string}
          status:
            type: object
            x-kubernetes-preserve-unknown-fields: true
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: cache-operator
  namespace: c03-lab8-op
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: c03-lab8-cache-operator
rules:
- 'apiGroups: [lab8.c03.example.com]'
  resources: [caches, caches/status]
  verbs: [get, list, watch, update, patch]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata:
  name: c03-lab8-cache-operator
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: ClusterRole
  name: c03-lab8-cache-operator
subjects:
- kind: ServiceAccount
  name: cache-operator
  namespace: c03-lab8-op
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cache-operator
  namespace: c03-lab8-op
spec:
  replicas: 1
  selector:
    matchLabels: {app: cache-operator}
  template:
    metadata:
      labels: {app: cache-operator}
    spec:
      serviceAccountName: cache-operator
      containers:
      - name: manager
        image: registry.k8s.io/e2e-test-images/agnhost:2.53
        args: [pause]
BUNDLE
