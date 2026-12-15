# incidents/c03-extensions.yaml k-ext-retention-field-vanishes
k delete crd backups.inc3.c03.example.com --ignore-not-found
fresh_ns c03-inc3
k apply -f - <<'CRD'
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: backups.inc3.c03.example.com
spec:
  group: inc3.c03.example.com
  scope: Namespaced
  names: {plural: backups, singular: backup, kind: Backup}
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
k wait --for=condition=Established crd/backups.inc3.c03.example.com --timeout=60s
wait_for 30 k -n c03-inc3 get backups.inc3.c03.example.com
k apply --validate=ignore -f - <<'CR'
apiVersion: inc3.c03.example.com/v1
kind: Backup
metadata: {name: nightly, namespace: c03-inc3}
spec: {target: orders-db, retention: 14}
---
apiVersion: inc3.c03.example.com/v1
kind: Backup
metadata: {name: weekly, namespace: c03-inc3}
spec: {target: orders-files, retention: 60}
CR
