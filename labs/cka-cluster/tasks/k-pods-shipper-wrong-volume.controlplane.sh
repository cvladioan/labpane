# incidents/c01-pods.yaml k-pods-shipper-wrong-volume
fresh_ns pods-weblog
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: weblog
  namespace: pods-weblog
spec:
  volumes:
  - name: shared
    emptyDir: {}
  - name: scratch
    emptyDir: {}
  containers:
  - name: app
    image: busybox:1.37
    command: ["sh", "-c", "while true; do echo tick >> /out/app.log; sleep 2; done"]
    volumeMounts:
    - name: shared
      mountPath: /out
  - name: shipper
    image: busybox:1.37
    command: ["sh", "-c", "touch /in/ready; tail -F /in/app.log"]
    volumeMounts:
    - name: scratch
      mountPath: /in
EOF
wait_pod pods-weblog weblog
