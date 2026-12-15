# incidents/c05-volumes.yaml k-vol-recreated-claim-pending
fresh_ns volinc2
k delete pv volinc2-pv --ignore-not-found
k apply -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolume
metadata:
  name: volinc2-pv
  annotations:
    ticket: t-4410
spec:
  capacity:
    storage: 1Gi
  accessModes: ["ReadWriteOnce"]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: volinc2
  hostPath:
    path: /var/labpane/volinc2
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: ledger-data
  namespace: volinc2
spec:
  accessModes: ["ReadWriteOnce"]
  storageClassName: volinc2
  resources:
    requests:
      storage: 1Gi
EOF2
for i in $(seq 30); do [ "$(k -n volinc2 get pvc ledger-data -o jsonpath={.status.phase})" = Bound ] && break; sleep 1; done
k -n volinc2 delete pvc ledger-data
for i in $(seq 30); do [ "$(k get pv volinc2-pv -o jsonpath={.status.phase})" = Released ] && break; sleep 1; done
k apply -f - <<'EOF2'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: ledger-data
  namespace: volinc2
spec:
  accessModes: ["ReadWriteOnce"]
  storageClassName: volinc2
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: ledger-app
  namespace: volinc2
spec:
  containers:
  - name: main
    image: busybox:1.37
    command: ["sleep", "3600"]
    volumeMounts:
    - name: data
      mountPath: /var/ledger
  volumes:
  - name: data
    persistentVolumeClaim:
      claimName: ledger-data
EOF2
