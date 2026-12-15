# items/c01-pods.yaml lab6
fresh_ns pods-initfix
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: report
  namespace: pods-initfix
  annotations:
    ticket: t-7001
spec:
  initContainers:
  - name: setup
    image: busybox:1.99
    command: ["sh", "-c", "true"]
  containers:
  - name: main
    image: nginx:1.27-alpine
EOF
sleep 8
