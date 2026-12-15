# items/c05-volumes.yaml l12
fresh_ns volhp
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: ingest
  namespace: volhp
spec:
  containers:
  - name: main
    image: busybox:1.37
    command: ["sh", "-c", "touch /in/ready; sleep 3600"]
    volumeMounts:
    - name: inbox
      mountPath: /in
  volumes:
  - name: inbox
    hostPath:
      path: /var/labpane/volhp/incoming
      type: Directory
EOF
