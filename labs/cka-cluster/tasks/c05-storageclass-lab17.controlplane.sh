# items/c05-storageclass.yaml lab17
fresh_ns scl-pin
rm -f /opt/answers/scl-pin-node.txt
kubectl apply -n scl-pin -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: pinned
spec:
  storageClassName: standard
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
EOF2
