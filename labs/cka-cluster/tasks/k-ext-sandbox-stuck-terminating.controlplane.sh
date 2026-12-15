# incidents/c03-extensions.yaml k-ext-sandbox-stuck-terminating
if k get crd sandboxes.inc2.c03.example.com >/dev/null 2>&1; then
  for n in $(k get sandboxes.inc2.c03.example.com -o name); do
    k patch $n --type=merge -p '{"metadata":{"finalizers":null}}' || true
  done
fi
k delete crd sandboxes.inc2.c03.example.com --ignore-not-found
k apply -f - <<'CRD'
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: sandboxes.inc2.c03.example.com
spec:
  group: inc2.c03.example.com
  scope: Cluster
  names: {plural: sandboxes, singular: sandbox, kind: Sandbox}
  versions:
  - name: v1
    served: true
    storage: true
    schema:
      openAPIV3Schema:
        type: object
        x-kubernetes-preserve-unknown-fields: true
CRD
k wait --for=condition=Established crd/sandboxes.inc2.c03.example.com --timeout=60s
wait_for 30 k get sandboxes.inc2.c03.example.com
k apply -f - <<'CR'
apiVersion: inc2.c03.example.com/v1
kind: Sandbox
metadata:
  name: sbx-orders
  finalizers: [sandboxes.inc2.c03.example.com/cleanup]
spec: {owner: orders}
---
apiVersion: inc2.c03.example.com/v1
kind: Sandbox
metadata:
  name: sbx-billing
spec: {owner: billing}
CR
k delete sandboxes.inc2.c03.example.com sbx-orders --wait=false
