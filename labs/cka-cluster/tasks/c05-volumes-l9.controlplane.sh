# items/c05-volumes.yaml l9
for pv in $(k get pv -o jsonpath='{.items[?(@.spec.claimRef.namespace=="volkeep")].metadata.name}'); do k delete pv "$pv" --wait=false || true; done
fresh_ns volkeep
k apply -f - <<'EOF'
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: keepdata
  namespace: volkeep
spec:
  accessModes: ["ReadWriteOnce"]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: keepwriter
  namespace: volkeep
spec:
  containers:
  - name: main
    image: busybox:1.37
    command: ["sh", "-c", "echo entry-1 > /data/entries; sleep 3600"]
    volumeMounts:
    - name: data
      mountPath: /data
  volumes:
  - name: data
    persistentVolumeClaim:
      claimName: keepdata
EOF
wait_for 50 k -n volkeep wait --for=condition=Ready pod/keepwriter --timeout=10s
