# incidents/c05-storageclass.yaml k-sc-expand-wrong-class
for s in $(kubectl get sc -o name); do [ "$s" = storageclass.storage.k8s.io/standard ] || kubectl annotate "$s" storageclass.kubernetes.io/is-default-class- >/dev/null || true; done
kubectl annotate sc standard storageclass.kubernetes.io/is-default-class=true --overwrite >/dev/null
kubectl delete sc sc-gp-std sc-gp-grow --ignore-not-found
fresh_ns sc-gp
kubectl apply -f - <<'EOF2'
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: sc-gp-std
provisioner: rancher.io/local-path
volumeBindingMode: WaitForFirstConsumer
---
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: sc-gp-grow
provisioner: rancher.io/local-path
volumeBindingMode: WaitForFirstConsumer
allowVolumeExpansion: true
EOF2
kubectl apply -n sc-gp -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: lake
  annotations:
    labpane/ticket: t-7310
spec:
  storageClassName: sc-gp-std
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: lake-user
spec:
  containers:
  - name: lake
    image: busybox:1.37
    command: ["sleep", "3600"]
    volumeMounts:
    - name: lake
      mountPath: /lake
  volumes:
  - name: lake
    persistentVolumeClaim:
      claimName: lake
EOF2
kubectl -n sc-gp wait --for=condition=Ready pod/lake-user --timeout=120s
