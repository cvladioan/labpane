# items/c05-storageclass.yaml lab13
for s in $(kubectl get sc -o name); do [ "$s" = storageclass.storage.k8s.io/standard ] || kubectl annotate "$s" storageclass.kubernetes.io/is-default-class- >/dev/null || true; done
kubectl annotate sc standard storageclass.kubernetes.io/is-default-class=true --overwrite >/dev/null
mkdir -p /opt/answers
rm -f /opt/answers/scl-default.txt
