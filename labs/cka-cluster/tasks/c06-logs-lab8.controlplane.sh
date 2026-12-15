# items/c06-logs.yaml lab8
fresh_ns logs-lab8
k -n logs-lab8 apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: trace
spec:
  nodeName: cka-worker
  containers:
  - name: emit
    image: busybox:1.37
    command: ["sh", "-c"]
    args:
    - |
      echo "tick 1"
      echo "warning code=1207"
      echo "fault code=8841" >&2
      echo "tick 2"
      sleep 3600
EOF
wait_pod logs-lab8 trace
