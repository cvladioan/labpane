# items/c05-volumes.yaml l8
fresh_ns volrel
k delete pv volrel-pv --ignore-not-found
k apply -f - <<'EOF'
apiVersion: v1
kind: PersistentVolume
metadata:
  name: volrel-pv
  annotations:
    labpane/ticket: t-8841
spec:
  capacity:
    storage: 1Gi
  accessModes: ["ReadWriteOnce"]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: volrel
  hostPath:
    path: /var/labpane/volrel
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: old
  namespace: volrel
spec:
  accessModes: ["ReadWriteOnce"]
  storageClassName: volrel
  resources:
    requests:
      storage: 1Gi
EOF
for i in $(seq 30); do [ "$(k -n volrel get pvc old -o jsonpath={.status.phase})" = Bound ] && break; sleep 1; done
k -n volrel delete pvc old
for i in $(seq 30); do [ "$(k get pv volrel-pv -o jsonpath={.status.phase})" = Released ] && break; sleep 1; done
