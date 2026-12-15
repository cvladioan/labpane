# items/c05-storageclass.yaml lab8
for s in $(kubectl get sc -o name); do [ "$s" = storageclass.storage.k8s.io/standard ] || kubectl annotate "$s" storageclass.kubernetes.io/is-default-class- >/dev/null || true; done
kubectl annotate sc standard storageclass.kubernetes.io/is-default-class=true --overwrite >/dev/null
fresh_ns scl-hand
kubectl delete pv scl-hand-pv --ignore-not-found --timeout=60s
kubectl apply -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolume
metadata:
  name: scl-hand-pv
spec:
  capacity:
    storage: 1Gi
  accessModes: [ReadWriteOnce]
  persistentVolumeReclaimPolicy: Retain
  hostPath:
    path: /tmp/scl-hand
    type: DirectoryOrCreate
EOF2
kubectl apply -n scl-hand -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: manual
spec:
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
EOF2
