# items/c02-controllers.yaml lab18
fresh_ns ctl-lab18
k -n ctl-lab18 create configmap export-conf --from-literal=fname=daily.txt
k -n ctl-lab18 apply -f - <<'YAML'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: export-data
spec:
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 50Mi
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
    - name: d
      mountPath: /data
  volumes:
  - name: d
    persistentVolumeClaim:
      claimName: export-data
YAML
wait_pod ctl-lab18 reader
