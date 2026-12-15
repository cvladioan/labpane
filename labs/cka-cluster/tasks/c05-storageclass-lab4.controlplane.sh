# items/c05-storageclass.yaml lab4
fresh_ns scl-wait
kubectl apply -n scl-wait -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: claim
  annotations:
    labpane/ticket: w1
spec:
  storageClassName: standard
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
EOF2
