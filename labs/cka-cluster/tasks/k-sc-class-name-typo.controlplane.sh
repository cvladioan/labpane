# incidents/c05-storageclass.yaml k-sc-class-name-typo
for s in $(kubectl get sc -o name); do [ "$s" = storageclass.storage.k8s.io/standard ] || kubectl annotate "$s" storageclass.kubernetes.io/is-default-class- >/dev/null || true; done
kubectl annotate sc standard storageclass.kubernetes.io/is-default-class=true --overwrite >/dev/null
fresh_ns sc-inv
kubectl apply -n sc-inv -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: inventory-data
spec:
  storageClassName: standrad
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: inventory
  annotations:
    labpane/ticket: t-8841
spec:
  replicas: 1
  selector:
    matchLabels:
      app: inventory
  template:
    metadata:
      labels:
        app: inventory
    spec:
      containers:
      - name: inventory
        image: busybox:1.37
        command: ["sleep", "3600"]
        volumeMounts:
        - name: data
          mountPath: /data
      volumes:
      - name: data
        persistentVolumeClaim:
          claimName: inventory-data
EOF2
