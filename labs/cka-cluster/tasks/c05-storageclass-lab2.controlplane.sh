# items/c05-storageclass.yaml lab2
for s in $(kubectl get sc -o name); do [ "$s" = storageclass.storage.k8s.io/standard ] || kubectl annotate "$s" storageclass.kubernetes.io/is-default-class- >/dev/null || true; done
kubectl annotate sc standard storageclass.kubernetes.io/is-default-class=true --overwrite >/dev/null
kubectl delete sc scl-tight --ignore-not-found
kubectl apply -f - <<'EOF2'
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: scl-tight
  annotations:
    labpane/ticket: sc-77
provisioner: rancher.io/local-path
volumeBindingMode: WaitForFirstConsumer
EOF2
