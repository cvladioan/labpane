# items/c05-storageclass.yaml lab12
for s in $(kubectl get sc -o name); do [ "$s" = storageclass.storage.k8s.io/standard ] || kubectl annotate "$s" storageclass.kubernetes.io/is-default-class- >/dev/null || true; done
kubectl annotate sc standard storageclass.kubernetes.io/is-default-class=true --overwrite >/dev/null
kubectl delete sc scl-slow --ignore-not-found
kubectl apply -f - <<'EOF2'
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: scl-slow
provisioner: rancher.io/local-path
volumeBindingMode: WaitForFirstConsumer
EOF2
fresh_ns scl-mig
kubectl apply -n scl-mig -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: cache-data
spec:
  storageClassName: scl-slow
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 500Mi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cache
  annotations:
    labpane/ticket: mig-9
spec:
  replicas: 1
  selector:
    matchLabels:
      app: cache
  template:
    metadata:
      labels:
        app: cache
    spec:
      containers:
      - name: cache
        image: busybox:1.37
        command: ["sleep", "3600"]
        volumeMounts:
        - name: data
          mountPath: /cache
      volumes:
      - name: data
        persistentVolumeClaim:
          claimName: cache-data
EOF2
kubectl -n scl-mig rollout status deploy/cache --timeout=120s
