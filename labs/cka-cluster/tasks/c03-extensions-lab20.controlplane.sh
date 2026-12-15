# items/c03-extensions.yaml lab20
k delete validatingadmissionpolicybinding c03-lab20-keep-cap-binding --ignore-not-found
k delete validatingadmissionpolicy c03-lab20-keep-cap --ignore-not-found
fresh_ns c03-lab20
k label ns c03-lab20 c03lab20=guarded --overwrite
k delete crd backups.lab20.c03.example.com --ignore-not-found
k apply -f - <<'CRD'
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: backups.lab20.c03.example.com
spec:
  group: lab20.c03.example.com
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
k wait --for=condition=Established crd/backups.lab20.c03.example.com --timeout=60s
wait_for 30 k -n c03-lab20 get backups.lab20.c03.example.com
