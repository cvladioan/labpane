# items/c03-extensions.yaml lab9
k delete sc c03-lab9-sc --ignore-not-found
fresh_ns c03-lab9
k apply -f - <<'YAML'
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: c03-lab9-sc
provisioner: csi.missing.example.com
reclaimPolicy: Delete
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: data
  namespace: c03-lab9
spec:
  accessModes: [ReadWriteOnce]
  storageClassName: c03-lab9-sc
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: reader
  namespace: c03-lab9
spec:
  containers:
  - name: reader
    image: busybox:1.37
    command: ["sleep", "3600"]
    volumeMounts:
    - name: data
      mountPath: /data
  volumes:
  - name: data
    persistentVolumeClaim:
      claimName: data
YAML
