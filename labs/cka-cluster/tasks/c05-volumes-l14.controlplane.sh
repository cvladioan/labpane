# items/c05-volumes.yaml l14
fresh_ns volask
rm -f /opt/answers/volask-pv.txt
k delete pv volask-a volask-b volask-c --ignore-not-found
k apply -f - <<'EOF'
apiVersion: v1
kind: PersistentVolume
metadata:
  name: volask-a
  labels:
    zone: west
spec:
  capacity:
    storage: 1Gi
  accessModes: ["ReadWriteOnce"]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: volask
  hostPath:
    path: /var/labpane/volask-a
---
apiVersion: v1
kind: PersistentVolume
metadata:
  name: volask-b
  labels:
    zone: east
spec:
  capacity:
    storage: 3Gi
  accessModes: ["ReadWriteOnce"]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: volask
  hostPath:
    path: /var/labpane/volask-b
---
apiVersion: v1
kind: PersistentVolume
metadata:
  name: volask-c
  labels:
    zone: east
spec:
  capacity:
    storage: 2Gi
  accessModes: ["ReadWriteOnce"]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: volask
  hostPath:
    path: /var/labpane/volask-c
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: pick
  namespace: volask
spec:
  accessModes: ["ReadWriteOnce"]
  storageClassName: volask
  selector:
    matchLabels:
      zone: east
  resources:
    requests:
      storage: 1Gi
EOF
for i in $(seq 30); do [ "$(k -n volask get pvc pick -o jsonpath={.status.phase})" = Bound ] && break; sleep 1; done
