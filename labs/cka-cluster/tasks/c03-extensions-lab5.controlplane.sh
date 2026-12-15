# items/c03-extensions.yaml lab5
rm -f /opt/answers/lab5-resources.txt
k delete clusterrolebinding c03-lab5-zone-viewer --ignore-not-found
k delete clusterrole c03-lab5-zone-viewer --ignore-not-found
for r in racks rigs zones; do k delete crd $r.lab5.c03.example.com --ignore-not-found; done
k delete crd beacons.other5.c03.example.com --ignore-not-found
mk() {
g=$1; p=$2; kind=$3
k apply -f - <<CRD
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: $p.$g
spec:
  group: $g
  scope: Cluster
  names: {plural: $p, singular: ${p%s}, kind: $kind}
  versions:
  - name: v1
    served: true
    storage: true
    schema:
      openAPIV3Schema:
        type: object
        x-kubernetes-preserve-unknown-fields: true
CRD
}
mk lab5.c03.example.com racks Rack
mk lab5.c03.example.com rigs Rig
mk lab5.c03.example.com zones Zone
mk other5.c03.example.com beacons Beacon
k wait --for=condition=Established crd/racks.lab5.c03.example.com crd/rigs.lab5.c03.example.com crd/zones.lab5.c03.example.com crd/beacons.other5.c03.example.com --timeout=60s
