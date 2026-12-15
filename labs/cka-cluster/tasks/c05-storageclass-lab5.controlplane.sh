# items/c05-storageclass.yaml lab5
for s in $(kubectl get sc -o name); do [ "$s" = storageclass.storage.k8s.io/standard ] || kubectl annotate "$s" storageclass.kubernetes.io/is-default-class- >/dev/null || true; done
kubectl annotate sc standard storageclass.kubernetes.io/is-default-class=true --overwrite >/dev/null
kubectl delete sc scl-media --ignore-not-found
fresh_ns scl-late
kubectl apply -n scl-late -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: media
spec:
  storageClassName: scl-media
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: player
  annotations:
    labpane/ticket: m1
spec:
  containers:
  - name: player
    image: busybox:1.37
    command: ["sleep", "3600"]
    volumeMounts:
    - name: media
      mountPath: /media
  volumes:
  - name: media
    persistentVolumeClaim:
      claimName: media
EOF2
