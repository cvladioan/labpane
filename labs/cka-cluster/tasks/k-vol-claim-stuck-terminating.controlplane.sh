# incidents/c05-volumes.yaml k-vol-claim-stuck-terminating
fresh_ns volinc5
k delete pv volinc5-pv --ignore-not-found
k apply -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolume
metadata:
  name: volinc5-pv
spec:
  capacity:
    storage: 1Gi
  accessModes: ["ReadWriteOnce"]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: volinc5
  hostPath:
    path: /var/labpane/volinc5
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: archive-store
  namespace: volinc5
spec:
  accessModes: ["ReadWriteOnce"]
  storageClassName: volinc5
  resources:
    requests:
      storage: 1Gi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: archive
  namespace: volinc5
spec:
  replicas: 1
  selector:
    matchLabels:
      app: archive
  template:
    metadata:
      labels:
        app: archive
    spec:
      containers:
      - name: main
        image: busybox:1.37
        command: ["sleep", "3600"]
        readinessProbe:
          exec:
            command: ["cat", "/archive/old.txt"]
          periodSeconds: 3
        volumeMounts:
        - name: data
          mountPath: /archive
      volumes:
      - name: data
        persistentVolumeClaim:
          claimName: archive-store
EOF2
wait_rollout volinc5 deploy/archive
k -n volinc5 delete pvc archive-store --wait=false
