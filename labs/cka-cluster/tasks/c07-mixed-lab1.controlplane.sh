# items/c07-mixed.yaml lab1
fresh_ns mx-store
k delete pv mx-pv-reports --ignore-not-found --wait=true
k apply -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolume
metadata:
  name: mx-pv-reports
spec:
  capacity:
    storage: 2Gi
  accessModes: [ReadWriteOnce]
  persistentVolumeReclaimPolicy: Delete
  storageClassName: mx-manual
  hostPath:
    path: /mnt/mx-reports
    type: DirectoryOrCreate
EOF2
