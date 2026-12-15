# incidents/c05-volumes.yaml k-vol-claim-name-typo
fresh_ns volinc1
k apply -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: uploads
  namespace: volinc1
  annotations:
    ticket: t-3302
spec:
  accessModes: ["ReadWriteOnce"]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: gallery
  namespace: volinc1
spec:
  replicas: 1
  selector:
    matchLabels:
      app: gallery
  template:
    metadata:
      labels:
        app: gallery
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
        volumeMounts:
        - name: media
          mountPath: /usr/share/nginx/media
      volumes:
      - name: media
        persistentVolumeClaim:
          claimName: upload
EOF2
