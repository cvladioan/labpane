# incidents/c05-storageclass.yaml k-sc-provisioner-name-typo
for s in $(kubectl get sc -o name); do [ "$s" = storageclass.storage.k8s.io/standard ] || kubectl annotate "$s" storageclass.kubernetes.io/is-default-class- >/dev/null || true; done
kubectl annotate sc standard storageclass.kubernetes.io/is-default-class=true --overwrite >/dev/null
kubectl delete sc sc-ledger-fast --ignore-not-found
fresh_ns sc-ledger
kubectl apply -f - <<'EOF2'
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: sc-ledger-fast
provisioner: rancher.io/local-pat
volumeBindingMode: WaitForFirstConsumer
EOF2
kubectl apply -n sc-ledger -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: ledger-data
spec:
  storageClassName: sc-ledger-fast
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger
  annotations:
    labpane/ticket: t-9120
spec:
  replicas: 1
  selector:
    matchLabels:
      app: ledger
  template:
    metadata:
      labels:
        app: ledger
    spec:
      containers:
      - name: ledger
        image: busybox:1.37
        command: ["sleep", "3600"]
        volumeMounts:
        - name: data
          mountPath: /ledger
      volumes:
      - name: data
        persistentVolumeClaim:
          claimName: ledger-data
EOF2
