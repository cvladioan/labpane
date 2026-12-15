# incidents/c01-pods.yaml k-pods-init-waits-for-sidecar
fresh_ns pods-report
k apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: report
  namespace: pods-report
spec:
  initContainers:
  - name: wait-cache
    image: busybox:1.37
    command: ["sh", "-c", "until wget -q -O /dev/null http://localhost:80; do sleep 2; done"]
  containers:
  - name: app
    image: busybox:1.37
    command: ["sleep", "3600"]
  - name: cache
    image: nginx:1.27-alpine
EOF
sleep 8
