# items/c03-extensions.yaml lab4
k delete crd scans.lab4.c03.example.com --ignore-not-found
fresh_ns c03-lab4
k apply -f - <<'CRD'
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: scans.lab4.c03.example.com
spec:
  group: lab4.c03.example.com
  scope: Namespaced
  names: {plural: scans, singular: scan, kind: Scan}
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
              target: {type: string}
CRD
k wait --for=condition=Established crd/scans.lab4.c03.example.com --timeout=60s
wait_for 30 k -n c03-lab4 get scans.lab4.c03.example.com
k apply -f - <<'CR'
apiVersion: lab4.c03.example.com/v1
kind: Scan
metadata: {name: nightly, namespace: c03-lab4}
spec: {target: web}
CR
