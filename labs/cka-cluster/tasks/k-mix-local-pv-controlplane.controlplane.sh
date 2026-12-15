# incidents/c07-mixed.yaml k-mix-local-pv-controlplane
fresh_ns mx-inc-vault
k delete pv mx-inc-pv-vault --ignore-not-found --wait=true
mkdir -p /mnt/mx-vault
k apply -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolume
metadata:
  name: mx-inc-pv-vault
spec:
  capacity:
    storage: 1Gi
  accessModes: [ReadWriteOnce]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: mx-inc-local
  local:
    path: /mnt/mx-vault
  nodeAffinity:
    required:
      nodeSelectorTerms:
      - matchExpressions:
        - key: kubernetes.io/hostname
          operator: In
          values: [cka-control-plane]
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: vault-data
  namespace: mx-inc-vault
spec:
  accessModes: [ReadWriteOnce]
  storageClassName: mx-inc-local
  resources:
    requests:
      storage: 1Gi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: vault
  namespace: mx-inc-vault
  annotations:
    mx/ticket: t-9005
spec:
  replicas: 1
  selector:
    matchLabels: {app: vault}
  template:
    metadata:
      labels: {app: vault}
    spec:
      containers:
      - name: nginx
        image: nginx:1.27-alpine
        volumeMounts:
        - name: data
          mountPath: /data
      volumes:
      - name: data
        persistentVolumeClaim:
          claimName: vault-data
EOF2
