# items/c03-etcd.yaml e12
mkdir -p /opt/backup
rm -rf /opt/backup/e12-crd.db /var/lib/etcd-restore-e12
k delete crd reports.e12.example.com --ignore-not-found
fresh_ns e12-crd
k apply -f - <<'YAML'
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: reports.e12.example.com
spec:
  group: e12.example.com
  scope: Namespaced
  names:
    plural: reports
    singular: report
    kind: Report
  versions:
  - name: v1
    served: true
    storage: true
    schema:
      openAPIV3Schema:
        type: object
        x-kubernetes-preserve-unknown-fields: true
YAML
k wait --for=condition=established crd/reports.e12.example.com --timeout=30s
k -n e12-crd apply -f - <<'YAML'
apiVersion: e12.example.com/v1
kind: Report
metadata:
  name: q3
spec:
  title: third quarter
YAML
