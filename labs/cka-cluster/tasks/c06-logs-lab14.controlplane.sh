# items/c06-logs.yaml lab14
rm -f /opt/answers/logs-lab14-line.txt
fresh_ns logs-lab14
k -n logs-lab14 create secret generic ingest-auth --from-literal=api-token=s3cr3tkey
k -n logs-lab14 apply -f - <<'EOF'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: ingest-data
spec:
  storageClassName: fast
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 100Mi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ingest
spec:
  replicas: 1
  selector:
    matchLabels: {app: ingest}
  template:
    metadata:
      labels: {app: ingest}
    spec:
      volumes:
      - name: data
        persistentVolumeClaim:
          claimName: ingest-data
      containers:
      - name: app
        image: busybox:1.37
        env:
        - name: TOKEN
          valueFrom:
            secretKeyRef:
              name: ingest-auth
              key: token
        volumeMounts:
        - name: data
          mountPath: /data
        command: ["sh", "-c"]
        args:
        - |
          echo "$TOKEN" > /data/last-token
          echo "ingest ok stored=$(wc -c < /data/last-token)"
          sleep 3600
EOF
wait_for 30 sh -c "k -n logs-lab14 get pod -l app=ingest -o name | grep -q pod"
