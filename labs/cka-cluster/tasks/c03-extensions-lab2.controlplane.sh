# items/c03-extensions.yaml lab2
k delete crd gadgets.lab2.c03.example.com --ignore-not-found
fresh_ns c03-lab2
k apply -f - <<'CRD'
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: gadgets.lab2.c03.example.com
spec:
  group: lab2.c03.example.com
  scope: Namespaced
  names: {plural: gadgets, singular: gadget, kind: Gadget}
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
              size: {type: integer}
              rack: {type: string}
CRD
k wait --for=condition=Established crd/gadgets.lab2.c03.example.com --timeout=60s
wait_for 30 k -n c03-lab2 get gadgets.lab2.c03.example.com
k apply -f - <<'CR'
apiVersion: lab2.c03.example.com/v1
kind: Gadget
metadata: {name: g1, namespace: c03-lab2}
spec: {size: 5, rack: rack-a}
CR
