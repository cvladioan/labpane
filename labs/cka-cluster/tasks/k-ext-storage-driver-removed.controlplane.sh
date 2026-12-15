# incidents/c03-extensions.yaml k-ext-storage-driver-removed
k delete sc c03-inc6-fast --ignore-not-found
fresh_ns c03-inc6
k apply -f - <<'YAML'
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: c03-inc6-fast
provisioner: fast.csi.c03.example.com
volumeBindingMode: WaitForFirstConsumer
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: ledger-data
  namespace: c03-inc6
spec:
  storageClassName: c03-inc6-fast
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: ledger
  namespace: c03-inc6
spec:
  containers:
  - name: app
    image: busybox:1.37
    command: [sh, -c, "echo ok > /data/f; sleep 3600"]
    volumeMounts:
    - name: d
      mountPath: /data
  volumes:
  - name: d
    persistentVolumeClaim:
      claimName: ledger-data
YAML
