# items/c01-pods.yaml lab8
fresh_ns pods-nightly
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: nightly
  namespace: pods-nightly
spec:
  containers:
  - name: job
    image: busybox:1.37
    command: ["sh", "-c", "echo nightly-done"]
EOF
sleep 5
