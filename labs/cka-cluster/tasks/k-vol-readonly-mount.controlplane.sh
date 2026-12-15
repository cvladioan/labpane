# incidents/c05-volumes.yaml k-vol-readonly-mount
fresh_ns volinc3
k apply -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: intake-data
  namespace: volinc3
  annotations:
    ticket: t-7019
spec:
  accessModes: ["ReadWriteOnce"]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: intake
  namespace: volinc3
spec:
  replicas: 1
  selector:
    matchLabels:
      app: intake
  template:
    metadata:
      labels:
        app: intake
    spec:
      containers:
      - name: main
        image: busybox:1.37
        command: ["sh", "-c", "echo started > /var/intake/state && sleep 3600"]
        volumeMounts:
        - name: data
          mountPath: /var/intake
          readOnly: true
      volumes:
      - name: data
        persistentVolumeClaim:
          claimName: intake-data
EOF2
sleep 15
