# items/c06-logs.yaml lab11
fresh_ns logs-lab11
k -n logs-lab11 apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: reports
  annotations:
    ticket: t-9921
spec:
  containers:
  - name: sidecar
    image: busybox:1.37
    command: ["sh", "-c", "echo sidecar heartbeat; sleep 3600"]
  - name: app
    image: busybox:1.37
    command: ["sh", "-c", "echo app report=ready; sleep 3600"]
EOF
wait_pod logs-lab11 reports
