# items/c06-monitoring.yaml lab17
fresh_ns mon-store
rm -f /opt/answers/mon-store-event.txt
k -n mon-store apply -f - <<'YAML'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: journal-data
spec:
  storageClassName: fast-ssd
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: journal
spec:
  containers:
  - name: app
    image: busybox:1.37
    command: ["sh", "-c", "while true; do date >> /data/log; sleep 5; done"]
    volumeMounts:
    - name: data
      mountPath: /data
  volumes:
  - name: data
    persistentVolumeClaim:
      claimName: journal-data
YAML
wait_for 60 kubectl -n mon-store get pod journal
