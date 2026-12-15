# incidents/c05-storageclass.yaml k-sc-stray-default
for s in $(kubectl get sc -o name); do [ "$s" = storageclass.storage.k8s.io/standard ] || kubectl annotate "$s" storageclass.kubernetes.io/is-default-class- >/dev/null || true; done
kubectl annotate sc standard storageclass.kubernetes.io/is-default-class=true --overwrite >/dev/null
kubectl delete sc sc-archive --ignore-not-found
fresh_ns sc-docs
kubectl apply -f - <<'EOF2'
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: sc-archive
  annotations:
    storageclass.kubernetes.io/is-default-class: "true"
provisioner: kubernetes.io/no-provisioner
volumeBindingMode: WaitForFirstConsumer
EOF2
sleep 4
kubectl apply -n sc-docs -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: notes
spec:
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: reader
spec:
  containers:
  - name: reader
    image: busybox:1.37
    command: ["sleep", "3600"]
    volumeMounts:
    - name: notes
      mountPath: /notes
  volumes:
  - name: notes
    persistentVolumeClaim:
      claimName: notes
EOF2
