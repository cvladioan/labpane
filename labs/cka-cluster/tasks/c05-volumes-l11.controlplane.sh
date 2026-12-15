# items/c05-volumes.yaml l11
fresh_ns volsub
k delete pv volsub-pv --ignore-not-found
k apply -f - <<'EOF'
apiVersion: v1
kind: PersistentVolume
metadata:
  name: volsub-pv
spec:
  capacity:
    storage: 1Gi
  accessModes: ["ReadWriteOnce"]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: volsub
  hostPath:
    path: /var/labpane/volsub
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: shared
  namespace: volsub
spec:
  accessModes: ["ReadWriteOnce"]
  storageClassName: volsub
  resources:
    requests:
      storage: 1Gi
EOF
for i in $(seq 30); do [ "$(k -n volsub get pvc shared -o jsonpath={.status.phase})" = Bound ] && break; sleep 1; done
