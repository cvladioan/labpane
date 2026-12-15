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
---
apiVersion: v1
kind: Pod
metadata:
  name: consumer
spec:
      containers:
  - name: c
    image: busybox:1.37
    command: ["sleep", "3600"]
    volumeMounts:
    - name: vol
      mountPath: /mnt/claim
  volumes:
  - name: vol
    persistentVolumeClaim:
      claimName: claims
EOF2
