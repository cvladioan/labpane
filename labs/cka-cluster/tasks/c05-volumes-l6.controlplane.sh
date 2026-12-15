# items/c05-volumes.yaml l6
fresh_ns volfixclass
k delete pv volfixclass-pv --ignore-not-found
k apply -f - <<'EOF'
apiVersion: v1
kind: PersistentVolume
metadata:
  name: volfixclass-pv
spec:
  capacity:
    storage: 2Gi
  accessModes: ["ReadWriteOnce"]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: volfixclass-gold
  hostPath:
    path: /var/labpane/volfixclass
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: reports
  namespace: volfixclass
spec:
  accessModes: ["ReadWriteOnce"]
  storageClassName: volfixclass-silver
  resources:
    requests:
      storage: 1Gi
EOF
