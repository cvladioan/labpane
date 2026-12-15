# items/c05-storageclass.yaml lab15
fresh_ns scl-grow
kubectl delete sc scl-grow --ignore-not-found
kubectl apply -f - <<'EOF2'
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: scl-grow
provisioner: rancher.io/local-path
volumeBindingMode: WaitForFirstConsumer
EOF2
kubectl apply -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: grow-data
  namespace: scl-grow
  annotations:
    ticket: t-6001
spec:
  accessModes: ["ReadWriteOnce"]
  storageClassName: scl-grow
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: grow-app
  namespace: scl-grow
spec:
  containers:
  - name: main
    image: busybox:1.37
    command: ["sleep", "3600"]
    volumeMounts:
    - name: data
      mountPath: /data
  volumes:
  - name: data
    persistentVolumeClaim:
      claimName: grow-data
EOF2
wait_for 55 kubectl -n scl-grow wait --for=condition=Ready pod/grow-app --timeout=10s
