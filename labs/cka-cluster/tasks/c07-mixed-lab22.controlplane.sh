# items/c07-mixed.yaml lab22
fresh_ns mx-op
k apply -f - <<'EOF2'
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: gadgets.mx.example.com
spec:
  group: mx.example.com
  scope: Namespaced
  names:
    plural: gadgets
    singular: gadget
    kind: Gadget
    shortNames: [gdg]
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
              size:
                type: integer
              color:
                type: string
EOF2
k wait --for=condition=Established crd/gadgets.mx.example.com --timeout=30s
k -n mx-op create serviceaccount gadget-bot
