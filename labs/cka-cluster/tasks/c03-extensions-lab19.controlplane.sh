# items/c03-extensions.yaml lab19
fresh_ns c03-lab19
k delete crd backups.lab19.c03.example.com --ignore-not-found
k apply -f - <<'CRD'
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: backups.lab19.c03.example.com
spec:
  group: lab19.c03.example.com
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
            required: [target, keepDays]
            properties:
              target: {type: string}
              keepDays: {type: integer, minimum: 1, maximum: 365}
CRD
k wait --for=condition=Established crd/backups.lab19.c03.example.com --timeout=60s
wait_for 30 k -n c03-lab19 get backups.lab19.c03.example.com
k -n c03-lab19 create serviceaccount backup-bot
