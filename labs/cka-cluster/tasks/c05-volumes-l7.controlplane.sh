# items/c05-volumes.yaml l7
fresh_ns volmode
k delete pv volmode-pv --ignore-not-found
k apply -f - <<'EOF'
apiVersion: v1
kind: PersistentVolume
metadata:
  name: volmode-pv
spec:
  capacity:
    storage: 1Gi
  accessModes: ["ReadWriteOnce"]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: volmode
  hostPath:
    path: /var/labpane/volmode
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: shared
  namespace: volmode
spec:
  accessModes: ["ReadWriteMany"]
  storageClassName: volmode
  resources:
    requests:
      storage: 1Gi
EOF
