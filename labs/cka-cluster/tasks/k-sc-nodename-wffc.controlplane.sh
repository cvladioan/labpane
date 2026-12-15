# incidents/c05-storageclass.yaml k-sc-nodename-wffc
for s in $(kubectl get sc -o name); do [ "$s" = storageclass.storage.k8s.io/standard ] || kubectl annotate "$s" storageclass.kubernetes.io/is-default-class- >/dev/null || true; done
kubectl annotate sc standard storageclass.kubernetes.io/is-default-class=true --overwrite >/dev/null
fresh_ns sc-queue
kubectl apply -n sc-queue -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: queue-data
  annotations:
    labpane/ticket: t-5502
spec:
  storageClassName: standard
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: queue
  annotations:
    labpane/ticket: t-5503
spec:
  replicas: 1
  selector:
    matchLabels:
      app: queue
  template:
    metadata:
      labels:
        app: queue
    spec:
      nodeName: cka-worker
      containers:
      - name: queue
        image: busybox:1.37
        command: ["sleep", "3600"]
        volumeMounts:
        - name: data
          mountPath: /queue
      volumes:
      - name: data
        persistentVolumeClaim:
          claimName: queue-data
EOF2
