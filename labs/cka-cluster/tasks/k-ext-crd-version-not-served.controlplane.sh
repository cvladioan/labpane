# incidents/c03-extensions.yaml k-ext-crd-version-not-served
k delete crd invoices.inc1.c03.example.com --ignore-not-found
fresh_ns c03-inc1
k apply -f - <<'CRD'
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: invoices.inc1.c03.example.com
spec:
  group: inc1.c03.example.com
  scope: Namespaced
  names: {plural: invoices, singular: invoice, kind: Invoice}
  versions:
  - name: v1
    served: true
    storage: true
    schema:
      openAPIV3Schema:
        type: object
        properties:
          spec:
            type: object
            properties:
              amount: {type: integer}
  - name: v2
    served: false
    storage: false
    schema:
      openAPIV3Schema:
        type: object
        properties:
          spec:
            type: object
            properties:
              amount: {type: integer}
CRD
k wait --for=condition=Established crd/invoices.inc1.c03.example.com --timeout=60s
wait_for 30 k -n c03-inc1 get invoices.inc1.c03.example.com
k apply -f - <<'CR'
apiVersion: inc1.c03.example.com/v1
kind: Invoice
metadata: {name: inv-1001, namespace: c03-inc1}
spec: {amount: 40}
CR
mkdir -p /root/inc1
cat > /root/inc1/invoice-v2.yaml <<'CR'
apiVersion: inc1.c03.example.com/v2
kind: Invoice
metadata:
  name: inv-2002
  namespace: c03-inc1
spec:
  amount: 75
CR
