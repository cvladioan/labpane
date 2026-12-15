# items/c05-storageclass.yaml lab6
for s in $(kubectl get sc -o name); do [ "$s" = storageclass.storage.k8s.io/standard ] || kubectl annotate "$s" storageclass.kubernetes.io/is-default-class- >/dev/null || true; done
kubectl annotate sc standard storageclass.kubernetes.io/is-default-class=true --overwrite >/dev/null
kubectl delete sc scl-silver --ignore-not-found
fresh_ns scl-silverns
